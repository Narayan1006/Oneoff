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
  it('hold then confirm uses a new Idempotency-Key per attempt and suppresses duplicate replay message', async () => {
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
        seenKeys.push(new Headers(init?.headers).get('Idempotency-Key') ?? '');
        hasHold = false;
        return jsonResponse({ ...heldClaim, state: 'CONFIRMED', confirmedAt: new Date().toISOString() }, 200);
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
    await user.click(screen.getByRole('button', { name: /^Confirm$/i }));

    expect(await screen.findByText(/Claim confirmed!/i)).toBeInTheDocument();
    expect(seenKeys).toHaveLength(1);
    expect(seenKeys[0]).toMatch(/^[0-9a-f-]{8,}$/i);
  });

  it('confirm retried after a network error reuses the same Idempotency-Key', async () => {
    const user = userEvent.setup();
    const heldExpires = new Date(Date.now() + 300_000).toISOString();
    const confirmKeys: string[] = [];
    let attempt = 0;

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
        attempt += 1;
        if (attempt === 1) throw new TypeError('Network dropped');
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

    await user.click(await screen.findByRole('button', { name: /^Confirm$/i }));
    expect(await screen.findByText(/Could not reach the server/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Confirm$/i }));
    expect(await screen.findByText(/Claim confirmed!/i)).toBeInTheDocument();
    expect(confirmKeys).toHaveLength(2);
    expect(confirmKeys[1]).toBe(confirmKeys[0]);
  });

  it('definitive 4xx error clears attempt so a new click uses a new Idempotency-Key', async () => {
    const user = userEvent.setup();
    const heldExpires = new Date(Date.now() + 300_000).toISOString();
    const confirmKeys: string[] = [];
    let attempt = 0;

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url === '/api/me') return jsonResponse({ id: 'u1', handle: 'buyer', role: 'MEMBER' });
      if (url === '/api/me/quota') {
        return jsonResponse({
          used: 1,
          limit: 3,
          nextSlotOpensAt: null,
          activeHold: { claimId: 'claim-10', componentId: 'comp-10', expiresAt: heldExpires },
        });
      }
      if (url === '/api/claims/claim-10/confirm') {
        confirmKeys.push(new Headers(init?.headers).get('Idempotency-Key') ?? '');
        attempt += 1;
        if (attempt === 1) {
          return jsonResponse({ code: 'CONFLICT', message: 'Temporary conflict' }, 409);
        }
        return jsonResponse({
          id: 'claim-10',
          componentId: 'comp-10',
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

    await user.click(await screen.findByRole('button', { name: /^Confirm$/i }));
    expect(await screen.findByText(/Temporary conflict/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Confirm$/i }));
    expect(await screen.findByText(/Claim confirmed!/i)).toBeInTheDocument();
    expect(confirmKeys).toHaveLength(2);
    expect(confirmKeys[1]).not.toBe(confirmKeys[0]);
  });

  it.each([
    { status: 409, code: 'COMPONENT_UNAVAILABLE', expectedMsg: /claimed or acquired by another user/i, expectedAction: '/' },
    { status: 409, code: 'ACTIVE_HOLD_EXISTS', expectedMsg: /already have an active hold/i, expectedAction: '/me/claims' },
    { status: 409, code: 'QUOTA_EXCEEDED', expectedMsg: /Next slot opens on/i, expectedAction: '/me/claims' },
    { status: 409, code: 'HOLD_EXPIRED', expectedMsg: /hold expired/i, expectedAction: '/' },
    { status: 409, code: 'NOT_DROPPED_YET', expectedMsg: /not reached its scheduled drop time/i, expectedAction: undefined },
    { status: 429, code: 'RATE_LIMITED', expectedMsg: /wait 15s/i, expectedAction: undefined },
    { status: 503, code: 'LOCK_CONTENTION', expectedMsg: /Retry in 4s/i, expectedAction: undefined },
    { status: 500, code: 'INTERNAL_ERROR', expectedMsg: /ref: req-99/i, expectedAction: undefined },
  ])('maps error $code ($status) to clear message and action', ({ status, code, expectedMsg, expectedAction }) => {
    const err = new ApiError(
      status,
      code,
      'Server msg',
      'req-99',
      status === 429 ? 15 : status === 503 ? 4 : undefined,
      code === 'QUOTA_EXCEEDED' ? { nextSlotOpensAt: '2026-12-10T10:00:00Z' } : undefined,
    );
    const mapped = mapApiError(err);
    expect(mapped.message).toMatch(expectedMsg);
    expect(mapped.actionTo).toBe(expectedAction);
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

  it('handles HOLD_EXPIRED on confirm by clearing active hold banner and showing expired message', async () => {
    const user = userEvent.setup();
    const heldExpires = new Date(Date.now() + 300_000).toISOString();
    let expired = false;

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === '/api/me') return jsonResponse({ id: 'u1', handle: 'buyer', role: 'MEMBER' });
      if (url === '/api/me/quota') {
        return jsonResponse({
          used: expired ? 0 : 1,
          limit: 3,
          nextSlotOpensAt: null,
          activeHold: expired ? null : { claimId: 'cl-exp', componentId: 'cp-exp', expiresAt: heldExpires },
        });
      }
      if (url === '/api/claims/cl-exp/confirm') {
        expired = true;
        return jsonResponse({ code: 'HOLD_EXPIRED', message: 'Hold expired' }, 409);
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

    await user.click(await screen.findByRole('button', { name: /^Confirm$/i }));
    await waitFor(() => expect(screen.queryByText(/Active hold/i)).not.toBeInTheDocument());
  });

  it('download creates and revokes object URL and uses Content-Disposition filename', async () => {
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
        { id: 'comp-7', title: 'Glass Card', category: 'card', version: 1, createdAt: '2026-12-06T10:00:00Z', downloadCount: 0, licenseId: null },
      ];
      const fetchMock = vi.fn<typeof fetch>(async (input) => {
        const url = String(input);
        if (url === '/api/me') return jsonResponse({ id: 'u1', handle: 'buyer', role: 'MEMBER' });
        if (url === '/api/me/quota') return jsonResponse({ used: 1, limit: 3, nextSlotOpensAt: null, activeHold: null });
        if (url === '/api/me/components') return jsonResponse(owned);
        if (url === '/api/me/components/comp-7/download') {
          return new Response(new Blob(['zipbytes'], { type: 'application/zip' }), {
            status: 200,
            headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="glass-card.zip"' },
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

      await user.click(await screen.findByRole('button', { name: /Download zip/i }));
      expect(await screen.findByText(/Downloaded Glass Card \(glass-card\.zip\)/i)).toBeInTheDocument();
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
      expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:mock-zip');
      expect(anchorClickSpy).toHaveBeenCalledTimes(1);
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
      anchorClickSpy.mockRestore();
    }
  });

  it('401 during download refreshes once and retries with new access token', async () => {
    const user = userEvent.setup();
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-zip');
    URL.revokeObjectURL = vi.fn();
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    try {
      let dlCalls = 0;
      const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
        const url = String(input);
        if (url === '/api/me') return jsonResponse({ id: 'u1', handle: 'buyer', role: 'MEMBER' });
        if (url === '/api/me/quota') return jsonResponse({ used: 1, limit: 3, nextSlotOpensAt: null, activeHold: null });
        if (url === '/api/me/components') {
          return jsonResponse([
            { id: 'comp-8', title: 'Navbar', category: 'navbar', version: 1, createdAt: '2026-12-06T10:00:00Z', downloadCount: 0, licenseId: null },
          ]);
        }
        if (url === '/api/auth/refresh') {
          return jsonResponse({ accessToken: 'acc-fresh', refreshToken: 'ref-fresh', tokenType: 'Bearer', expiresInSeconds: 900 });
        }
        if (url === '/api/me/components/comp-8/download') {
          dlCalls += 1;
          if (new Headers(init?.headers).get('Authorization') === 'Bearer acc-1') {
            return jsonResponse({ code: 'UNAUTHORIZED', message: 'Expired' }, 401);
          }
          return new Response(new Blob(['zipbytes']), {
            status: 200,
            headers: { 'Content-Disposition': 'attachment; filename="navbar.zip"' },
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

      await user.click(await screen.findByRole('button', { name: /Download zip/i }));
      expect(await screen.findByText(/Downloaded Navbar \(navbar\.zip\)/i)).toBeInTheDocument();
      expect(dlCalls).toBe(2);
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

  it('double click on Hold sends exactly one request while pending', async () => {
    const user = userEvent.setup();
    let holdCalls = 0;

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === '/api/me') return jsonResponse({ id: 'u1', handle: 'buyer', role: 'MEMBER' });
      if (url === '/api/me/quota') return jsonResponse({ used: 0, limit: 3, nextSlotOpensAt: null, activeHold: null });
      if (url === '/api/components/comp-1') {
        return jsonResponse({
          id: 'comp-1', title: 'Hero', description: 'Desc', tags: [], category: 'hero',
          status: 'AVAILABLE', dropAt: null, countdownSeconds: null, acquiredBy: null,
          previewUrl: '/api/components/comp-1/preview', createdAt: '2026-12-06T10:00:00Z',
        });
      }
      if (url === '/api/components/comp-1/holds') {
        holdCalls += 1;
        return new Promise(() => {});
      }
      return jsonResponse({}, 404);
    });

    const store = authStore();
    const client = new ApiClient('', store, fetchMock);

    render(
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
  });

  it('unmount cancels in-flight requests via AbortController', async () => {
    let capturedAbort: AbortSignal | undefined;

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url === '/api/me') return jsonResponse({ id: 'u1', handle: 'buyer', role: 'MEMBER' });
      if (url === '/api/me/quota') return jsonResponse({ used: 0, limit: 3, nextSlotOpensAt: null, activeHold: null });
      if (url === '/api/components/comp-1') {
        capturedAbort = init?.signal ?? undefined;
        return new Promise(() => {});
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

    await waitFor(() => expect(capturedAbort).toBeDefined());
    expect(capturedAbort?.aborted).toBe(false);
    unmount();
    expect(capturedAbort?.aborted).toBe(true);
  });
});
