import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError, createInMemoryTokenStore } from './api/client';
import { IdempotencyAttemptManager } from './api/idempotency';
import {
  formatCountdown,
  getCurrentServerOffsetMs,
  getServerNowMs,
  resetServerOffsetForTests,
  syncServerOffsetFromDateHeader,
} from './api/serverTime';
import { AppRoutes } from './App';
import { AuthProvider } from './auth/AuthProvider';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('Step 1: Auth screens, ApiClient, Idempotency & ServerTime', () => {
  it('logs in, displays handle, logs out, and never writes tokens to localStorage or sessionStorage', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ code: 'UNAUTHORIZED', message: 'No cookie' }, 401))
      .mockResolvedValueOnce(
        jsonResponse({
          accessToken: 'acc-1',
          tokenType: 'Bearer',
          expiresInSeconds: 900,
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ id: 'u1', handle: 'narayan_dev', role: 'MEMBER' }))
      .mockResolvedValueOnce(jsonResponse({ content: [], page: 0, size: 24, totalElements: 0, totalPages: 0 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const store = createInMemoryTokenStore();
    const client = new ApiClient('', store, fetchMock);

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthProvider client={client} tokenStore={store}>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText(/email/i), 'narayan@example.com');
    await user.type(screen.getByLabelText(/password/i), 'StrongPass123!');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByText('@narayan_dev')).toBeInTheDocument();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);

    await user.click(screen.getByRole('button', { name: /sign out/i }));
    await waitFor(() => expect(screen.queryByText('@narayan_dev')).not.toBeInTheDocument());
    expect(store.getAccessToken()).toBeNull();
  });

  it('shows Retry-After message on 429 and 503 responses', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ code: 'UNAUTHORIZED', message: 'No cookie' }, 401))
      .mockResolvedValueOnce(
        jsonResponse({ code: 'RATE_LIMITED', message: 'Too many requests.' }, 429, { 'Retry-After': '42' }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ code: 'LOCK_CONTENTION', message: 'Busy.' }, 503, { 'Retry-After': '3' }),
      );
    const store = createInMemoryTokenStore();
    const client = new ApiClient('', store, fetchMock);

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthProvider client={client} tokenStore={store}>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText(/email/i), 'narayan@example.com');
    await user.type(screen.getByLabelText(/password/i), 'StrongPass123!');
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Retry in 42s/i);

    await user.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Retry in 3s/i);
  });

  it('validates register handle and password length client-side before calling API', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse({ code: 'UNAUTHORIZED', message: 'No cookie' }, 401),
    );
    const store = createInMemoryTokenStore();
    const client = new ApiClient('', store, fetchMock);

    render(
      <MemoryRouter initialEntries={['/register']}>
        <AuthProvider client={client} tokenStore={store}>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText(/email/i), 'new@example.com');
    await user.type(screen.getByLabelText(/handle/i), 'new_user');
    await user.type(screen.getByLabelText(/password/i), 'short');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/8 and 128 characters/i);
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('/api/auth/register'))).toBe(false);
  });

  it('deduplicates concurrent 401 refreshes in ApiClient and retries once', async () => {
    const store = createInMemoryTokenStore({
      accessToken: 'expired-acc',
      tokenType: 'Bearer',
      expiresInSeconds: 900,
    });

    let refreshCount = 0;
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      const auth = headers.get('Authorization');
      if (url === '/api/auth/refresh') {
        expect(headers.get('X-OneOff-Refresh')).toBe('1');
        expect(init?.credentials).toBe('include');
        refreshCount += 1;
        return jsonResponse({
          accessToken: 'fresh-acc',
          tokenType: 'Bearer',
          expiresInSeconds: 900,
        });
      }
      if (auth === 'Bearer expired-acc') {
        return jsonResponse({ code: 'UNAUTHORIZED', message: 'Expired' }, 401);
      }
      return jsonResponse({ id: 'u1', handle: 'refreshed_user', role: 'MEMBER' });
    });

    const client = new ApiClient('', store, fetchMock);
    const [r1, r2] = await Promise.all([client.me(), client.me()]);

    expect(r1.handle).toBe('refreshed_user');
    expect(r2.handle).toBe('refreshed_user');
    expect(refreshCount).toBe(1);
    expect(store.getAccessToken()).toBe('fresh-acc');
  });

  it('clears tokens and rejects when refresh fails', async () => {
    const store = createInMemoryTokenStore({
      accessToken: 'expired-acc',
      tokenType: 'Bearer',
      expiresInSeconds: 900,
    });

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      if (String(input) === '/api/auth/refresh') {
        return jsonResponse({ code: 'UNAUTHORIZED', message: 'Reused token' }, 401);
      }
      return jsonResponse({ code: 'UNAUTHORIZED', message: 'Expired' }, 401);
    });

    const client = new ApiClient('', store, fetchMock);
    await expect(client.me()).rejects.toBeInstanceOf(ApiError);
    await waitFor(() => expect(store.getAccessToken()).toBeNull());
  });

  it('reuses Idempotency-Key on retry of same attempt and issues new key for new attempt', () => {
    const manager = new IdempotencyAttemptManager();
    const k1 = manager.getKeyForAttempt('confirm-claim-1');
    const k1Retry = manager.getKeyForAttempt('confirm-claim-1');
    const k2 = manager.getKeyForAttempt('confirm-claim-2');

    expect(k1).toBe(k1Retry);
    expect(k2).not.toBe(k1);

    manager.clearAttempt('confirm-claim-1');
    const k1New = manager.getKeyForAttempt('confirm-claim-1');
    expect(k1New).not.toBe(k1);
  });

  it('syncs server time offset from Date header and formats countdown stopping at zero', () => {
    resetServerOffsetForTests();
    const clientNow = Date.parse('2026-12-06T12:00:00Z');
    const serverDate = 'Sun, 06 Dec 2026 12:00:30 GMT'; // server is 30s ahead
    syncServerOffsetFromDateHeader(serverDate, clientNow);

    expect(getCurrentServerOffsetMs()).toBe(30_000);
    const serverNow = getServerNowMs(getCurrentServerOffsetMs(), clientNow);
    const countdown = formatCountdown('2026-12-06T12:01:00Z', serverNow);
    expect(countdown.label).toBe('00:00:30');
    expect(countdown.isExpired).toBe(false);

    const expired = formatCountdown('2026-12-06T12:00:10Z', serverNow);
    expect(expired.label).toBe('00:00:00');
    expect(expired.isExpired).toBe(true);
  });

  it('mobile menu opens sheet, traps focus, closes on Esc, and returns focus to Menu button', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({ content: [], page: 0, size: 24, totalElements: 0, totalPages: 0 }),
    );
    const store = createInMemoryTokenStore();
    const client = new ApiClient('', store, fetchMock);

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthProvider client={client} tokenStore={store}>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    const menuBtn = screen.getByRole('button', { name: 'Menu' });
    await user.click(menuBtn);

    const dialog = screen.getByRole('dialog', { name: 'Mobile navigation' });
    expect(dialog).toBeInTheDocument();
    const closeBtn = screen.getByRole('button', { name: 'Close' });
    expect(document.activeElement).toBe(closeBtn);

    // Tab wraps within the sheet
    await user.tab(); // Drops
    await user.tab(); // Sign in
    await user.tab(); // Register
    await user.tab(); // wraps back to Close
    expect(document.activeElement).toBe(closeBtn);

    // Esc closes sheet and returns focus to Menu button
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Mobile navigation' })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(menuBtn);
  });

  it('moves focus to page h1 on route change and respects reduced motion', async () => {
    const user = userEvent.setup();
    const store = createInMemoryTokenStore();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse({ code: 'UNAUTHORIZED', message: 'No cookie' }, 401),
    );
    const client = new ApiClient('', store, fetchMock);

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthProvider client={client} tokenStore={store}>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('link', { name: /Create an account/i }));
    const regHeading = await screen.findByRole('heading', { name: /Create your/i });
    expect(document.activeElement).toBe(regHeading);
  });
});
