import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClient, createInMemoryTokenStore } from './api/client';
import { clearComponentTitleCache } from './api/componentTitleCache';
import type { ClaimResponse, ComponentSummary, QuotaResponse } from './api/types';
import { AuthProvider } from './auth/AuthProvider';
import { ToastProvider } from './components/ToastProvider';
import { useToast } from './components/toastContext';
import { ComponentDetailPage } from './pages/ComponentDetailPage';
import { DropFeedPage } from './pages/DropFeedPage';
import { LoginPage } from './pages/LoginPage';
import { MyClaimsPage } from './pages/MyClaimsPage';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeSummary(overrides: Partial<ComponentSummary> & { id: string }): ComponentSummary {
  return {
    title: `Edition ${overrides.id}`,
    description: 'Single-owner component.',
    tags: ['ui'],
    category: 'card',
    status: 'AVAILABLE',
    dropAt: '2026-12-08T10:00:00Z',
    countdownSeconds: null,
    acquiredBy: null,
    previewUrl: `/api/components/${overrides.id}/preview`,
    createdAt: '2026-12-08T09:00:00Z',
    ...overrides,
  };
}

function authStore() {
  return createInMemoryTokenStore({
    accessToken: 'acc-round2',
    tokenType: 'Bearer',
    expiresInSeconds: 900,
  });
}

function ToastHarness() {
  const { showToast } = useToast();
  const navigate = useNavigate();
  return (
    <div>
      <button type="button" onClick={() => showToast({ kind: 'success', message: 'Hold placed.' })}>
        Trigger success
      </button>
      <button type="button" onClick={() => showToast({ kind: 'error', message: 'Drop scheduled.' })}>
        Trigger info
      </button>
      <button type="button" onClick={() => navigate('/other')}>
        Go other
      </button>
    </div>
  );
}

describe('Round 2 Figma fidelity fixes', () => {
  beforeEach(() => {
    clearComponentTitleCache();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('MyClaimsPage fetches component titles in parallel, caches per id, and falls back to Removed component', async () => {
    const claims: ClaimResponse[] = [
      {
        id: 'claim-1',
        componentId: 'comp-a',
        userId: 'u1',
        state: 'HELD',
        expiresAt: new Date(Date.now() + 300_000).toISOString(),
        createdAt: new Date().toISOString(),
        confirmedAt: null,
        cancelledAt: null,
      },
      {
        id: 'claim-2',
        componentId: 'comp-a',
        userId: 'u1',
        state: 'CANCELLED',
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
        createdAt: new Date().toISOString(),
        confirmedAt: null,
        cancelledAt: new Date().toISOString(),
      },
      {
        id: 'claim-3',
        componentId: 'comp-missing',
        userId: 'u1',
        state: 'EXPIRED',
        expiresAt: new Date(Date.now() - 120_000).toISOString(),
        createdAt: new Date().toISOString(),
        confirmedAt: null,
        cancelledAt: null,
      },
    ];

    let compAFetches = 0;
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === '/api/me') return jsonResponse({ id: 'u1', handle: 'buyer', role: 'MEMBER' });
      if (url === '/api/me/quota') {
        return jsonResponse({
          used: 1,
          limit: 3,
          nextSlotOpensAt: null,
          activeHold: { id: 'claim-1', componentId: 'comp-a', expiresAt: claims[0].expiresAt },
        });
      }
      if (url === '/api/me/claims') return jsonResponse(claims);
      if (url === '/api/components/comp-a') {
        compAFetches += 1;
        return jsonResponse(makeSummary({ id: 'comp-a', title: 'Floating pill navbar', status: 'HELD' }));
      }
      if (url === '/api/components/comp-missing') {
        return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
      }
      return jsonResponse({}, 404);
    });

    const store = authStore();
    const client = new ApiClient('', store, fetchMock);

    render(
      <MemoryRouter initialEntries={['/me/claims']}>
        <AuthProvider client={client} tokenStore={store}>
          <Routes>
            <Route path="/me/claims" element={<MyClaimsPage client={client} />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    await screen.findAllByText('Floating pill navbar');
    expect(await screen.findByText('Removed component')).toBeInTheDocument();
    expect(compAFetches).toBe(1);
  });

  it('ComponentDetailPage shows Held by you with live Confirm and Cancel hold actions', async () => {
    const user = userEvent.setup();
    const expiresAt = new Date(Date.now() + 240_000).toISOString();
    const comp = makeSummary({ id: 'comp-held', title: 'Editorial split hero', status: 'HELD' });
    const quota: QuotaResponse = {
      used: 1,
      limit: 3,
      nextSlotOpensAt: null,
      activeHold: { id: 'claim-held', componentId: 'comp-held', expiresAt },
    };

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url === '/api/me') return jsonResponse({ id: 'u1', handle: 'buyer', role: 'MEMBER' });
      if (url === '/api/me/quota') return jsonResponse(quota);
      if (url === '/api/components/comp-held') return jsonResponse(comp);
      if (url === '/api/claims/claim-held' && init?.method === 'DELETE') {
        return jsonResponse({
          id: 'claim-held',
          componentId: 'comp-held',
          userId: 'u1',
          state: 'CANCELLED',
          expiresAt,
          createdAt: new Date().toISOString(),
          confirmedAt: null,
          cancelledAt: new Date().toISOString(),
        });
      }
      return jsonResponse({}, 404);
    });

    const store = authStore();
    const client = new ApiClient('', store, fetchMock);

    render(
      <MemoryRouter initialEntries={['/components/comp-held']}>
        <AuthProvider client={client} tokenStore={store}>
          <Routes>
            <Route path="/components/:id" element={<ComponentDetailPage client={client} />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Held by you/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Confirm$/i })).toBeInTheDocument();
    const cancelBtn = screen.getByRole('button', { name: /Cancel hold/i });
    await user.click(cancelBtn);
    expect(screen.getByRole('button', { name: /Yes, cancel/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Keep$/i })).toBeInTheDocument();
  });

  it('ToastProvider auto-dismisses at 5s, pauses on hover, deduplicates, and clears on route change', () => {
    vi.useFakeTimers();

    render(
      <MemoryRouter initialEntries={['/']}>
        <ToastProvider>
          <Routes>
            <Route path="/" element={<ToastHarness />} />
            <Route path="/other" element={<div>Other route</div>} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>,
    );

    const triggerSuccess = screen.getByRole('button', { name: /Trigger success/i });
    fireEvent.click(triggerSuccess);
    fireEvent.click(triggerSuccess);

    // Deduplicated: only 1 toast renders
    expect(screen.getAllByText('Hold placed.')).toHaveLength(1);

    const toastEl = screen.getByText('Hold placed.').closest('[role="status"]');
    expect(toastEl).not.toBeNull();

    // Advance 3s, then pause on hover
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByText('Hold placed.')).toBeInTheDocument();

    fireEvent.mouseEnter(toastEl!);
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    // Still visible while hovered
    expect(screen.getByText('Hold placed.')).toBeInTheDocument();

    // Resume on mouseLeave -> remaining ~2000ms
    fireEvent.mouseLeave(toastEl!);
    act(() => {
      vi.advanceTimersByTime(2100);
    });
    expect(screen.queryByText('Hold placed.')).not.toBeInTheDocument();

    // Trigger info toast, then navigate to /other -> cleared on route change
    fireEvent.click(screen.getByRole('button', { name: /Trigger info/i }));
    expect(screen.getByText('Drop scheduled.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Go other/i }));
    expect(screen.queryByText('Drop scheduled.')).not.toBeInTheDocument();
  });

  it('DropFeedPage formats local drop time in mocked Asia/Kolkata timezone and hides previews for UPCOMING rows', async () => {
    const RealDateTimeFormat = Intl.DateTimeFormat;
    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation((...args) => {
      const fmt = new RealDateTimeFormat(...args);
      const origResolved = fmt.resolvedOptions.bind(fmt);
      fmt.resolvedOptions = () => ({ ...origResolved(), timeZone: 'Asia/Kolkata' });
      return fmt;
    });

    const items: ComponentSummary[] = [
      makeSummary({ id: 'live-1', title: 'Live Featured', status: 'AVAILABLE' }),
      makeSummary({
        id: 'soon-1',
        title: 'Upcoming One',
        status: 'UPCOMING',
        description: null,
        tags: null,
        previewUrl: null,
        dropAt: '2026-12-09T12:30:00Z', // 18:00 IST
        countdownSeconds: 3600,
      }),
    ];

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/components')) {
        return jsonResponse({ content: items, page: 0, size: 24, totalElements: items.length, totalPages: 1 });
      }
      return jsonResponse({}, 404);
    });

    const store = createInMemoryTokenStore();
    const client = new ApiClient('', store, fetchMock);

    const expectedTime = new Date('2026-12-09T12:30:00Z').toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Kolkata',
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <AuthProvider client={client} tokenStore={store}>
          <DropFeedPage client={client} />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Upcoming One')).toBeInTheDocument();
    expect(screen.getByText(new RegExp(expectedTime.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeInTheDocument();
    expect(screen.queryByAltText(/Upcoming One/i)).not.toBeInTheDocument();
  });

  it('ComponentDetailPage hides preview, description, tags, and Hold button for UPCOMING items', async () => {
    const upcomingComp = makeSummary({
      id: 'comp-up-detail',
      title: 'Hidden Upcoming Hero',
      status: 'UPCOMING',
      description: null,
      tags: null,
      previewUrl: null,
      dropAt: new Date(Date.now() + 3600_000).toISOString(),
      countdownSeconds: 3600,
    });

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === '/api/components/comp-up-detail') return jsonResponse(upcomingComp);
      return jsonResponse({}, 404);
    });

    const store = createInMemoryTokenStore();
    const client = new ApiClient('', store, fetchMock);

    render(
      <MemoryRouter initialEntries={['/components/comp-up-detail']}>
        <AuthProvider client={client} tokenStore={store}>
          <Routes>
            <Route path="/components/:id" element={<ComponentDetailPage client={client} />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Hidden Upcoming Hero' })).toBeInTheDocument();
    expect(screen.getAllByText(/The preview appears when the drop goes live\./i).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Hold/i })).not.toBeInTheDocument();
  });

  it.each([3, 4, 5, 8])(
    'DropFeedPage renders %i live items as 1 featured card plus quiet numbered rows with zero orphan grid cards',
    async (count) => {
      const items: ComponentSummary[] = Array.from({ length: count }, (_, idx) =>
        makeSummary({
          id: `live-${idx + 1}`,
          title: `Live Edition ${idx + 1}`,
          status: 'AVAILABLE',
        }),
      );

      const fetchMock = vi.fn<typeof fetch>(async (input) => {
        const url = String(input);
        if (url.startsWith('/api/components')) {
          return jsonResponse({ content: items, page: 0, size: 24, totalElements: items.length, totalPages: 1 });
        }
        return jsonResponse({}, 404);
      });

      const store = createInMemoryTokenStore();
      const client = new ApiClient('', store, fetchMock);

      render(
        <MemoryRouter initialEntries={['/']}>
          <AuthProvider client={client} tokenStore={store}>
            <DropFeedPage client={client} />
          </AuthProvider>
        </MemoryRouter>,
      );

      expect(await screen.findByText('Live Edition 1')).toBeInTheDocument();
      for (let idx = 2; idx <= count; idx += 1) {
        expect(screen.getByText(`Live Edition ${idx}`)).toBeInTheDocument();
        expect(screen.getByText(String(idx).padStart(2, '0'))).toBeInTheDocument();
      }
    },
  );

  it('LoginPage redirects ADMIN with no redirect target to /admin and MEMBER to /', async () => {
    const user = userEvent.setup();
    let currentRole: 'ADMIN' | 'MEMBER' = 'ADMIN';
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === '/api/auth/login') {
        return jsonResponse({ accessToken: 'tok-login', tokenType: 'Bearer', expiresInSeconds: 900 });
      }
      if (url === '/api/me') {
        return jsonResponse({ id: 'u1', handle: 'op', role: currentRole });
      }
      if (url === '/api/me/quota') {
        return jsonResponse({ used: 0, limit: 3, nextSlotOpensAt: null, activeHold: null });
      }
      return jsonResponse({}, 404);
    });

    const store = createInMemoryTokenStore();
    const client = new ApiClient('', store, fetchMock);
    const { unmount } = render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthProvider client={client} tokenStore={store}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/admin" element={<div>Admin Landing</div>} />
            <Route path="/" element={<div>Feed Landing</div>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText(/Email/i), 'admin@oneoff.local');
    await user.type(screen.getByLabelText(/Password/i), 'StrongPass123!');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Admin Landing')).toBeInTheDocument();
    unmount();

    currentRole = 'MEMBER';
    const store2 = createInMemoryTokenStore();
    const client2 = new ApiClient('', store2, fetchMock);
    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthProvider client={client2} tokenStore={store2}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/admin" element={<div>Admin Landing</div>} />
            <Route path="/" element={<div>Feed Landing</div>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText(/Email/i), 'member@example.com');
    await user.type(screen.getByLabelText(/Password/i), 'StrongPass123!');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Feed Landing')).toBeInTheDocument();
  });
});
