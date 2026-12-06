import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError, type TokenStore } from './api/client';
import type { TokenResponse } from './api/types';
import { AppRoutes } from './App';
import { AuthProvider } from './auth/AuthProvider';

function createMemoryTokenStore(initial?: TokenResponse): TokenStore {
  let current: TokenResponse | null = initial ?? null;
  return {
    getAccessToken: () => current?.accessToken ?? null,
    getRefreshToken: () => current?.refreshToken ?? null,
    setTokens: (tokens) => {
      current = tokens;
    },
    clear: () => {
      current = null;
    },
  };
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('Auth screens and ApiClient', () => {
  it('logs in and displays authenticated handle', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({
          accessToken: 'acc-1',
          refreshToken: 'ref-1',
          tokenType: 'Bearer',
          expiresInSeconds: 900,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ id: 'u1', handle: 'narayan_dev', role: 'MEMBER' }),
      );

    const store = createMemoryTokenStore();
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

    expect(await screen.findByText(/Welcome, @narayan_dev/i)).toBeInTheDocument();
  });

  it('shows rate-limit retry message on 429 login', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse(
        { code: 'RATE_LIMITED', message: 'Too many requests.' },
        429,
        { 'Retry-After': '42' },
      ),
    );
    const store = createMemoryTokenStore();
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
  });

  it('validates register password length client-side before calling API', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>();
    const store = createMemoryTokenStore();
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
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('deduplicates concurrent 401 refreshes in ApiClient and retries once', async () => {
    const store = createMemoryTokenStore({
      accessToken: 'expired-acc',
      refreshToken: 'valid-ref',
      tokenType: 'Bearer',
      expiresInSeconds: 900,
    });

    let refreshCount = 0;
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const auth = new Headers(init?.headers).get('Authorization');
      if (url === '/api/auth/refresh') {
        refreshCount += 1;
        return jsonResponse({
          accessToken: 'fresh-acc',
          refreshToken: 'fresh-ref',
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

  it('throws ApiError and clears tokens when refresh fails', async () => {
    const store = createMemoryTokenStore({
      accessToken: 'expired-acc',
      refreshToken: 'bad-ref',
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
});
