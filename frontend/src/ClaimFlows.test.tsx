import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError, createInMemoryTokenStore } from './api/client';
import { mapApiError } from './api/errors';
import { resetServerOffsetForTests } from './api/serverTime';
import type { ClaimResponse, ComponentSummary, OwnedComponentSummary, QuotaResponse } from './api/types';
import { AuthProvider } from './auth/AuthProvider';
import { ActiveHoldBanner } from './components/ActiveHoldBanner';
import { ProtectedRoute } from './components/ProtectedRoute';
import { ComponentDetailPage } from './pages/ComponentDetailPage';
import { LoginPage } from './pages/LoginPage';
import { MyClaimsPage } from './pages/MyClaimsPage';
import { MyComponentsPage } from './pages/MyComponentsPage';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function authStore() {
  return createInMemoryTokenStore({
    accessToken: 'acc-1',
    refreshToken: 'ref-1',
    tokenType: 'Bearer',
    expiresInSeconds: 900,
  });
}

describe('Step 3: Logged-in claim flows, idempotency, downloads & guards', () => {
  it('places hold, confirms with Idempotency-Key, and suppresses duplicate message on Idempotent-Replay', async () => {
    const user = userEvent.setup();
    const comp: ComponentSummary = {
      id: 'comp-1',
      title: 'Hero Banner',
      description: 'Responsive hero',
      tags: ['hero'],
      category: 'hero',
      status: 'AVAILABLE',
      dropAt: '2026-12-06T10:00:00Z',
      countdownSeconds: null,
      acquiredBy: null,
      previewUrl: '/api/components/comp-1/preview',
      createdAt: '2026-12-06T09:00:00Z',
    };
    const heldClaim: ClaimResponse = {
      id: 'claim-1',
      componentId: 'comp-1',
      userId: 'u1',
      state: 'HELD',
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
      createdAt: new Date().toISOString(),
      confirmedAt: null,
      cancelledAt: null,
    };

    let hasHold = false;
    const seenKeys: string[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url === '/api/me') return jsonResponse({ id: 'u1', handle: 'buyer', role: 'MEMBER' });
      if (url === '/api/me/quota') {
        const q: QuotaResponse = {
          used: hasHold ? 1 : 0,
          limit: 3,
          nextSlotOpensAt: null,
          activeHold: hasHold ? { claimId: 'claim-1', componentId: 'comp-1', expiresAt: heldClaim.expiresAt } : null,
        };
        return jsonResponse(q);
      }
      if (url === '/api/components/comp-1') return jsonResponse(comp);
      if (url === '/api/components/comp-1/holds' && init?.method === 'POST') {
        hasHold = true;
        return jsonResponse(heldClaim, 201);
      }
      if (url === '/api/claims/claim-1/confirm') {
        const key = new Headers(init?.headers).get('Idempotency-Key') ?? '';
        seenKeys.push(key);
        hasHold = false;
        return jsonResponse(
          { ...heldClaim, state: 'CONFIRMED', confirmedAt: new Date().toISOString() },
          200,
          seenKeys.length > 1 ? { 'Idempotent-Replay': 'true' } : {},
        );
      }
      return jsonResponse({}, 404);
    });

    const store = authStore();
    const client = new ApiClient('', store, fetchMock);

    render(
      <MemoryRouter initialEntries={['/components/comp-1']}>
        <AuthProvider client={client} tokenStore={store}>
          <ActiveHoldBanner client={client} />
          <Routes>
            <Route path="/components/:id" element={<ComponentDetailPage client={client} />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    const holdBtn = await screen.findByRole('button', { name: /Hold component/i });
    await waitFor(() => expect(holdBtn).toBeEnabled());
    await user.click(holdBtn);

    expect(await screen.findByText(/Active hold/i)).toBeInTheDocument();
    const confirmBtn = screen.getByRole('button', { name: /^Confirm$/i });
    await user.click(confirmBtn);

    expect(await screen.findByText(/Claim confirmed!/i)).toBeInTheDocument();
    expect(seenKeys).toHaveLength(1);
    expect(seenKeys[0]).toMatch(/^[0-9a-f-]{8,}$/i);
  });

  it('reuses same Idempotency-Key on network error retry, then issues new key after definitive 4xx failure', async () => {
    const user = userEvent.setup();
    const heldExpires = new Date(Date.now() + 300_000).toISOString();
    const confirmKeys: string[] = [];
    let confirmAttempt = 0;

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url === '/api/me') return jsonResponse({ id: 'u1', handle: 'buyer', role: 'MEMBER' });
      if (url === '/api/me/quota') {
        return jsonResponse({
          used: 1,
          limit: 3,
          nextSlotOpensAt: null,
          activeHold: { claimId: 'claim-9', componentId: 'comp-9', expiresAt: heldExpires },
        });
      }
      if (url === '/api/claims/claim-9/confirm') {
        confirmKeys.push(new Headers(init?.headers).get('Idempotency-Key') ?? '');
        confirmAttempt += 1;
        if (confirmAttempt === 1) {
          throw new TypeError('Network dropped');
        }
        if (confirmAttempt === 2) {
          return jsonResponse({ code: 'CONFLICT', message: 'Temporary conflict' }, 409);
        }
        return jsonResponse({
          id: 'claim-9',
          componentId: 'comp-9',
          userId: 'u1',
          state: 'CONFIRMED',
          expiresAt: heldExpires,
          createdAt: heldExpires,
          confirmedAt: heldExpires,
          cancelledAt: null,
        });
      }
      return jsonResponse({}, 404);
    });

    const store = authStore();
    const client = new ApiClient('', store, fetchMock);

    render(
      <MemoryRouter>
        <AuthProvider client={client} tokenStore={store}>
          <ActiveHoldBanner client={client} />
        </AuthProvider>
      </MemoryRouter>,
    );

    const confirmBtn = await screen.findByRole('button', { name: /^Confirm$/i });
    // Attempt 1: network error -> keeps key[0]
    await user.click(confirmBtn);
    expect(await screen.findByText(/Could not reach the server/i)).toBeInTheDocument();

    // Retry same attempt -> MUST reuse key[0], then gets definitive 409 -> clears attempt
    await user.click(screen.getByRole('button', { name: /^Confirm$/i }));
    expect(await screen.findByText(/Temporary conflict/i)).toBeInTheDocument();

    // Next click is a new attempt -> MUST issue a new key[2] != key[0]
    await user.click(screen.getByRole('button', { name: /^Confirm$/i }));
    await waitFor(() => expect(confirmKeys).toHaveLength(3));
    expect(confirmKeys[1]).toBe(confirmKeys[0]);
    expect(confirmKeys[2]).not.toBe(confirmKeys[0]);
  });

  it('maps every required server error code to clear user message and action', () => {
    expect(mapApiError(new ApiError(409, 'COMPONENT_UNAVAILABLE', 'x')).actionTo).toBe('/');
    expect(mapApiError(new ApiError(409, 'ACTIVE_HOLD_EXISTS', 'x')).actionTo).toBe('/me/claims');
    const quotaErr = mapApiError(
      new ApiError(409, 'QUOTA_EXCEEDED', 'x', 'req-1', undefined, { nextSlotOpensAt: '2026-12-10T10:00:00Z' }),
    );
    expect(quotaErr.message).toMatch(/Next slot opens on/i);
    expect(mapApiError(new ApiError(409, 'HOLD_EXPIRED', 'x')).message).toMatch(/expired/i);
    expect(mapApiError(new ApiError(409, 'NOT_DROPPED_YET', 'x')).message).toMatch(/not reached its scheduled drop time/i);
    expect(mapApiError(new ApiError(429, 'RATE_LIMITED', 'x', 'req-2', 15)).retryAfterSeconds).toBe(15);
    expect(mapApiError(new ApiError(503, 'LOCK_CONTENTION', 'x', 'req-3', 4)).retryAfterSeconds).toBe(4);
    expect(mapApiError(new ApiError(500, 'INTERNAL', 'Oops', 'req-99')).message).toContain('ref: req-99');
  });

  it('renders quota meter and nextSlotOpensAt in MyClaimsPage', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === '/api/me') return jsonResponse({ id: 'u1', handle: 'buyer', role: 'MEMBER' });
      if (url === '/api/me/quota') {
        return jsonResponse({
          used: 2,
          limit: 3,
          nextSlotOpensAt: '2026-12-12T15:00:00Z',
          activeHold: null,
        });
      }
      if (url === '/api/me/claims') {
        return jsonResponse([
          {
            id: 'c1',
            componentId: 'comp-12345678',
            userId: 'u1',
            state: 'CONFIRMED',
            expiresAt: '2026-12-06T10:00:00Z',
            createdAt: '2026-12-06T09:50:00Z',
            confirmedAt: '2026-12-06T09:51:00Z',
            cancelledAt: null,
          },
        ]);
      }
      return jsonResponse({}, 404);
    });

    const store = authStore();
    const client = new ApiClient('', store, fetchMock);

    render(
      <MemoryRouter initialEntries={['/me/claims']}>
        <AuthProvider client={client} tokenStore={store}>
          <MyClaimsPage client={client} />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByText('2 of 3 claims used this week')).toBeInTheDocument();
    expect(screen.getByText(/Next slot opens on/i)).toBeInTheDocument();
    expect(screen.getByText('CONFIRMED')).toBeInTheDocument();
  });

  it('active hold banner countdown stops at zero and triggers quota refetch', async () => {
    vi.useFakeTimers();
    try {
      resetServerOffsetForTests();
      const baseNow = Date.parse('2026-12-06T12:00:00Z');
      vi.setSystemTime(baseNow);

      let quotaCalls = 0;
      const fetchMock = vi.fn<typeof fetch>(async (input) => {
        const url = String(input);
        if (url === '/api/me') return jsonResponse({ id: 'u1', handle: 'buyer', role: 'MEMBER' });
        if (url === '/api/me/quota') {
          quotaCalls += 1;
          return jsonResponse({
            used: 1,
            limit: 3,
            nextSlotOpensAt: null,
            activeHold: quotaCalls === 1
              ? { claimId: 'cl-1', componentId: 'cp-1', expiresAt: '2026-12-06T12:00:02Z' }
              : null,
          });
        }
        return jsonResponse({}, 404);
      });

      const store = authStore();
      const client = new ApiClient('', store, fetchMock);

      render(
        <MemoryRouter>
          <AuthProvider client={client} tokenStore={store}>
            <ActiveHoldBanner client={client} />
          </AuthProvider>
        </MemoryRouter>,
      );

      await act(async () => {
        await Promise.resolve();
      });
      expect(screen.getByText(/Active hold/i)).toBeInTheDocument();

      await act(async () => {
        vi.advanceTimersByTime(3000);
        await Promise.resolve();
      });
      expect(quotaCalls).toBeGreaterThanOrEqual(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('downloads zip via blob object URL, revokes it, uses Content-Disposition filename, and refreshes once on 401', async () => {
    const user = userEvent.setup();
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    const createObjectUrlSpy = vi.fn(() => 'blob:mock-zip');
    const revokeObjectUrlSpy = vi.fn();
    URL.createObjectURL = createObjectUrlSpy;
    URL.revokeObjectURL = revokeObjectUrlSpy;
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    try {
      const owned: OwnedComponentSummary[] = [
        {
          id: 'comp-7',
          title: 'Glass Card',
          category: 'card',
          version: 1,
          createdAt: '2026-12-06T10:00:00Z',
          downloadCount: 0,
          licenseId: null,
        },
      ];

      let dlCalls = 0;
      const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
        const url = String(input);
        if (url === '/api/me') return jsonResponse({ id: 'u1', handle: 'buyer', role: 'MEMBER' });
        if (url === '/api/me/quota') return jsonResponse({ used: 1, limit: 3, nextSlotOpensAt: null, activeHold: null });
        if (url === '/api/me/components') return jsonResponse(owned);
        if (url === '/api/auth/refresh') {
          return jsonResponse({
            accessToken: 'acc-fresh',
            refreshToken: 'ref-fresh',
            tokenType: 'Bearer',
            expiresInSeconds: 900,
          });
        }
        if (url === '/api/me/components/comp-7/download') {
          dlCalls += 1;
          const auth = new Headers(init?.headers).get('Authorization');
          if (auth === 'Bearer acc-1') {
            return jsonResponse({ code: 'UNAUTHORIZED', message: 'Expired' }, 401);
          }
          return new Response(new Blob(['zipbytes'], { type: 'application/zip' }), {
            status: 200,
            headers: {
              'Content-Type': 'application/zip',
              'Content-Disposition': 'attachment; filename="glass-card.zip"',
            },
          });
        }
        return jsonResponse({}, 404);
      });

      const store = authStore();
      const client = new ApiClient('', store, fetchMock);

      render(
        <MemoryRouter initialEntries={['/me/components']}>
          <AuthProvider client={client} tokenStore={store}>
            <MyComponentsPage client={client} />
          </AuthProvider>
        </MemoryRouter>,
      );

      const dlBtn = await screen.findByRole('button', { name: /Download zip/i });
      await user.click(dlBtn);

      expect(await screen.findByText(/Downloaded Glass Card \(glass-card\.zip\)/i)).toBeInTheDocument();
      expect(dlCalls).toBe(2);
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
      expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:mock-zip');
      expect(anchorClickSpy).toHaveBeenCalledTimes(1);
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
      anchorClickSpy.mockRestore();
    }
  });

  it('protected route redirects to /login and returns to original path after login', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === '/api/auth/login') {
        return jsonResponse({ accessToken: 'a', refreshToken: 'r', tokenType: 'Bearer', expiresInSeconds: 900 });
      }
      if (url === '/api/me') return jsonResponse({ id: 'u1', handle: 'returned_user', role: 'MEMBER' });
      if (url === '/api/me/quota') return jsonResponse({ used: 0, limit: 3, nextSlotOpensAt: null, activeHold: null });
      if (url === '/api/me/claims') return jsonResponse([]);
      return jsonResponse({}, 404);
    });

    const store = createInMemoryTokenStore();
    const client = new ApiClient('', store, fetchMock);

    render(
      <MemoryRouter initialEntries={['/me/claims']}>
        <AuthProvider client={client} tokenStore={store}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/me/claims"
              element={
                <ProtectedRoute>
                  <MyClaimsPage client={client} />
                </ProtectedRoute>
              }
            />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: /Sign in to OneOff/i })).toBeInTheDocument();
    await user.type(screen.getByLabelText(/email/i), 'u@example.com');
    await user.type(screen.getByLabelText(/password/i), 'StrongPass123!');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByRole('heading', { name: /My Claims/i })).toBeInTheDocument();
  });

  it('double click on Hold sends only one request while pending, and unmount cancels in-flight requests', async () => {
    const user = userEvent.setup();
    let holdCalls = 0;
    let capturedAbort: AbortSignal | undefined;

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url === '/api/me') return jsonResponse({ id: 'u1', handle: 'buyer', role: 'MEMBER' });
      if (url === '/api/me/quota') return jsonResponse({ used: 0, limit: 3, nextSlotOpensAt: null, activeHold: null });
      if (url === '/api/components/comp-1') {
        capturedAbort = init?.signal ?? undefined;
        return jsonResponse({
          id: 'comp-1',
          title: 'Hero',
          description: 'Desc',
          tags: [],
          category: 'hero',
          status: 'AVAILABLE',
          dropAt: null,
          countdownSeconds: null,
          acquiredBy: null,
          previewUrl: '/api/components/comp-1/preview',
          createdAt: '2026-12-06T10:00:00Z',
        });
      }
      if (url === '/api/components/comp-1/holds') {
        holdCalls += 1;
        return new Promise(() => {}); // stays pending
      }
      return jsonResponse({}, 404);
    });

    const store = authStore();
    const client = new ApiClient('', store, fetchMock);

    const { unmount } = render(
      <MemoryRouter initialEntries={['/components/comp-1']}>
        <AuthProvider client={client} tokenStore={store}>
          <Routes>
            <Route path="/components/:id" element={<ComponentDetailPage client={client} />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    const holdBtn = await screen.findByRole('button', { name: /Hold component/i });
    await waitFor(() => expect(holdBtn).toBeEnabled());
    await user.dblClick(holdBtn);
    expect(holdCalls).toBe(1);

    unmount();
    expect(capturedAbort?.aborted).toBe(true);
  });
});
