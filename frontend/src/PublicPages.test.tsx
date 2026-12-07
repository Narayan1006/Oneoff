import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ApiClient, createInMemoryTokenStore } from './api/client';
import { resetServerOffsetForTests, syncServerOffsetFromDateHeader } from './api/serverTime';
import type { ComponentPage, ComponentSummary } from './api/types';
import { AuthProvider } from './auth/AuthProvider';
import { Countdown } from './components/Countdown';
import { ComponentDetailPage } from './pages/ComponentDetailPage';
import { DropFeedPage } from './pages/DropFeedPage';

function makeComponent(overrides: Partial<ComponentSummary> = {}): ComponentSummary {
  return {
    id: 'comp-1',
    title: 'Glass Card',
    description: 'Frosted glass card component',
    tags: ['card', 'tailwind'],
    category: 'card',
    status: 'AVAILABLE',
    dropAt: '2026-12-06T10:00:00Z',
    countdownSeconds: null,
    acquiredBy: null,
    previewUrl: '/api/components/comp-1/preview',
    createdAt: '2026-12-06T09:00:00Z',
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('Step 2: Public drop feed, countdown, and component detail page', () => {
  it('renders Live now, Dropping soon, and Acquired sections', async () => {
    const page: ComponentPage = {
      content: [
        makeComponent({ id: 'c-live', title: 'Live Hero', status: 'AVAILABLE' }),
        makeComponent({
          id: 'c-up',
          title: 'Upcoming Navbar',
          status: 'UPCOMING',
          dropAt: new Date(Date.now() + 3600_000).toISOString(),
        }),
        makeComponent({
          id: 'c-acq',
          title: 'Acquired Footer',
          status: 'ACQUIRED',
          acquiredBy: 'alice_dev',
        }),
      ],
      page: 0,
      size: 24,
      totalElements: 3,
      totalPages: 1,
    };

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse(page));
    const client = new ApiClient('', createInMemoryTokenStore(), fetchMock);

    render(
      <MemoryRouter>
        <DropFeedPage client={client} />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Live now' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Dropping soon' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Acquired' })).toBeInTheDocument();
    expect(screen.getByText('Live Hero')).toBeInTheDocument();
    expect(screen.getByText('Upcoming Navbar')).toBeInTheDocument();
    expect(screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === 'Acquired by @alice_dev')).toBeInTheDocument();
  });

  it('countdown uses server offset and stops at zero', () => {
    vi.useFakeTimers();
    try {
      resetServerOffsetForTests();
      const baseNow = Date.parse('2026-12-06T12:00:00Z');
      vi.setSystemTime(baseNow);
      // Server is 5s ahead -> target 8s from clientNow is only 3s away on server
      syncServerOffsetFromDateHeader('Sun, 06 Dec 2026 12:00:05 GMT', baseNow);

      render(<Countdown targetIso="2026-12-06T12:00:08Z" />);
      expect(screen.getAllByText('Drops in 00:00:03').length).toBeGreaterThan(0);

      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(screen.getByText('Drops in 00:00:00')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('filters by status and category change API request params', async () => {
    const user = userEvent.setup();
    const emptyPage: ComponentPage = { content: [], page: 0, size: 24, totalElements: 0, totalPages: 0 };
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => jsonResponse(emptyPage));
    const client = new ApiClient('', createInMemoryTokenStore(), fetchMock);

    render(
      <MemoryRouter>
        <DropFeedPage client={client} />
      </MemoryRouter>,
    );

    await screen.findByText(/No components match your filters/i);

    await user.selectOptions(screen.getByLabelText(/Status/i), 'UPCOMING');
    await user.selectOptions(screen.getByLabelText(/Category/i), 'navbar');

    await waitFor(() => {
      const urls = fetchMock.mock.calls.map((c) => String(c[0]));
      expect(urls.some((u) => u.includes('status=UPCOMING') && u.includes('category=navbar'))).toBe(true);
    });
  });

  it('renders error state and retries on button click', async () => {
    const user = userEvent.setup();
    const okPage: ComponentPage = {
      content: [makeComponent({ id: 'c1', title: 'Recovered Card' })],
      page: 0,
      size: 24,
      totalElements: 1,
      totalPages: 1,
    };

    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ code: 'INTERNAL_ERROR', message: 'Boom' }, 500))
      .mockResolvedValueOnce(jsonResponse(okPage));
    const client = new ApiClient('', createInMemoryTokenStore(), fetchMock);

    render(
      <MemoryRouter>
        <DropFeedPage client={client} />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(/We could not load the drops/i);
    await user.click(screen.getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText('Recovered Card')).toBeInTheDocument();
  });

  it('renders skeleton while loading and cancels in-flight request on unmount', () => {
    let capturedSignal: AbortSignal | undefined;
    const fetchMock = vi.fn<typeof fetch>(
      (_input, init) =>
        new Promise(() => {
          capturedSignal = init?.signal ?? undefined;
        }),
    );
    const client = new ApiClient('', createInMemoryTokenStore(), fetchMock);

    const { unmount } = render(
      <MemoryRouter>
        <DropFeedPage client={client} />
      </MemoryRouter>,
    );

    expect(screen.getByLabelText('Loading components')).toBeInTheDocument();
    expect(capturedSignal?.aborted).toBe(false);
    unmount();
    expect(capturedSignal?.aborted).toBe(true);
  });

  it('component detail page shows Acquired by @handle, disabled Hold, Log in to claim, and no source paths', async () => {
    const detail = makeComponent({
      id: 'comp-42',
      title: 'Pricing Matrix',
      status: 'ACQUIRED',
      acquiredBy: 'bob_builder',
    });
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse(detail));
    const store = createInMemoryTokenStore();
    const client = new ApiClient('', store, fetchMock);

    const { container } = render(
      <MemoryRouter initialEntries={['/components/comp-42']}>
        <AuthProvider client={client} tokenStore={store}>
          <Routes>
            <Route path="/components/:id" element={<ComponentDetailPage client={client} />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Pricing Matrix' })).toBeInTheDocument();
    expect(screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === 'Acquired by @bob_builder')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Hold component/i })).toBeDisabled();
    expect(screen.getByRole('link', { name: /Log in to claim/i })).toBeInTheDocument();
    expect(container.textContent).not.toContain('sourceZipPath');
    expect(container.textContent).not.toContain('.zip');
  });

  it('refetches when countdown reaches zero, keeps Hold disabled while server still says UPCOMING, then enables when AVAILABLE', async () => {
    vi.useFakeTimers();
    try {
      resetServerOffsetForTests();
      const baseNow = Date.parse('2026-12-06T12:00:00Z');
      vi.setSystemTime(baseNow);

      const upcomingItem = makeComponent({
        id: 'comp-drop',
        title: 'Scheduled Drop',
        status: 'UPCOMING',
        dropAt: '2026-12-06T12:00:02Z',
      });
      const availableItem = makeComponent({
        id: 'comp-drop',
        title: 'Scheduled Drop',
        status: 'AVAILABLE',
        dropAt: '2026-12-06T12:00:02Z',
      });

      let callCount = 0;
      const fetchMock = vi.fn<typeof fetch>(async (input) => {
        const url = String(input);
        if (url === '/api/me') {
          return jsonResponse({ id: 'u1', handle: 'buyer', role: 'MEMBER' });
        }
        if (url === '/api/me/quota') {
          return jsonResponse({ used: 0, limit: 3, nextSlotOpensAt: null, activeHold: null });
        }
        callCount += 1;
        // 1st call: initial load (UPCOMING)
        // 2nd call: refetch at countdown zero (server still says UPCOMING)
        // 3rd call: backoff retry (server now says AVAILABLE)
        return jsonResponse(callCount <= 2 ? upcomingItem : availableItem);
      });

      const store = createInMemoryTokenStore({
        accessToken: 'acc-1',
        refreshToken: 'ref-1',
        tokenType: 'Bearer',
        expiresInSeconds: 900,
      });
      const client = new ApiClient('', store, fetchMock);

      render(
        <MemoryRouter initialEntries={['/components/comp-drop']}>
          <AuthProvider client={client} tokenStore={store}>
            <Routes>
              <Route path="/components/:id" element={<ComponentDetailPage client={client} />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>,
      );

      await act(async () => {
        await Promise.resolve();
      });

      expect(screen.getByRole('button', { name: /Hold component/i })).toBeDisabled();

      // Advance past dropAt (2s) -> Countdown hits zero -> refetch 2 (still UPCOMING)
      await act(async () => {
        vi.advanceTimersByTime(2500);
        await Promise.resolve();
      });
      expect(screen.getByRole('button', { name: /Hold component/i })).toBeDisabled();

      // Advance past 1.5s backoff -> refetch 3 (server now says AVAILABLE)
      await act(async () => {
        vi.advanceTimersByTime(1600);
        await Promise.resolve();
      });
      expect(screen.getByRole('button', { name: /Hold component/i })).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });
});
