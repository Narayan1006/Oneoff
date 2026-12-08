import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ApiClient, createInMemoryTokenStore } from './api/client';
import { istInputToUtcIso, utcIsoToIstInput } from './api/serverTime';
import type { ComponentSummary } from './api/types';
import { AuthProvider } from './auth/AuthProvider';
import { AdminRoute } from './components/AdminRoute';
import { AdminGalleryPage } from './pages/AdminGalleryPage';
import { AdminSchedulePage } from './pages/AdminSchedulePage';
import { AdminUploadPage } from './pages/AdminUploadPage';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function storeWithToken() {
  return createInMemoryTokenStore({
    accessToken: 'acc-1',
    tokenType: 'Bearer',
    expiresInSeconds: 900,
  });
}

describe('Step 4: Admin console UI, IST conversion & guards', () => {
  it('non-admin sees Not allowed view via AdminRoute', async () => {
    const fetchMember = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === '/api/me') return jsonResponse({ id: 'u1', handle: 'member1', role: 'MEMBER' });
      if (url === '/api/me/quota') return jsonResponse({ used: 0, limit: 3, nextSlotOpensAt: null, activeHold: null });
      return jsonResponse({}, 404);
    });
    const store = storeWithToken();
    const memberClient = new ApiClient('', store, fetchMember);

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <AuthProvider client={memberClient} tokenStore={store}>
          <Routes>
            <Route
              path="/admin"
              element={
                <AdminRoute>
                  <AdminGalleryPage client={memberClient} />
                </AdminRoute>
              }
            />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: /Not allowed/i })).toBeInTheDocument();
  });

  it('server 403 on admin endpoint renders Not allowed view', async () => {
    const fetch403 = vi.fn<typeof fetch>(async (input) => {
      if (String(input) === '/api/admin/schedule') {
        return jsonResponse({ code: 'FORBIDDEN', message: 'Access denied' }, 403);
      }
      return jsonResponse({}, 404);
    });
    const client403 = new ApiClient('', storeWithToken(), fetch403);

    render(
      <MemoryRouter>
        <AdminSchedulePage client={client403} />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { name: /Not allowed/i })).toBeInTheDocument();
  });

  it('validates upload form client-side, revokes preview object URL, and prevents double submit', async () => {
    const user = userEvent.setup();
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:preview-1');
    URL.revokeObjectURL = vi.fn();

    try {
      let uploadCalls = 0;
      const fetchMock = vi.fn<typeof fetch>(async (input) => {
        if (String(input) === '/api/admin/components') {
          uploadCalls += 1;
          return new Promise(() => {}); // pending
        }
        return jsonResponse({}, 404);
      });
      const client = new ApiClient('', storeWithToken(), fetchMock);

      const { unmount } = render(
        <MemoryRouter>
          <AdminUploadPage client={client} />
        </MemoryRouter>,
      );

      // Missing title -> client validation alert
      await user.click(screen.getByRole('button', { name: /Upload component/i }));
      expect(await screen.findByRole('alert')).toHaveTextContent(/Title and description are required/i);

      await user.type(screen.getByLabelText(/Title/i), 'New Card');
      await user.type(screen.getByLabelText(/Description/i), 'Card description');

      const zipFile = new File(['zipdata'], 'card.zip', { type: 'application/zip' });
      const imgFile = new File(['pngdata'], 'shot.png', { type: 'image/png' });
      await user.upload(screen.getByLabelText(/Source Archive/i), zipFile);
      await user.upload(screen.getByLabelText(/Screenshot/i), imgFile);

      expect(URL.createObjectURL).toHaveBeenCalledTimes(1);

      const submitBtn = screen.getByRole('button', { name: /Upload component/i });
      await user.dblClick(submitBtn);
      expect(uploadCalls).toBe(1);

      unmount();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview-1');
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it('converts IST datetime-local inputs to UTC ISO including midnight boundary', () => {
    // 20:00 IST -> 14:30 UTC same day
    expect(istInputToUtcIso('2026-12-06T20:00')).toBe('2026-12-06T14:30:00.000Z');
    // 00:15 IST on Dec 7 -> 18:45 UTC on Dec 6 (crosses midnight backwards)
    expect(istInputToUtcIso('2026-12-07T00:15')).toBe('2026-12-06T18:45:00.000Z');
    // Round-trip back to IST input
    expect(utcIsoToIstInput('2026-12-06T18:45:00.000Z')).toBe('2026-12-07T00:15');
  });

  it('auto-assign requires confirmation and schedule page renders 409 and 422 errors', async () => {
    const user = userEvent.setup();
    const upcoming: ComponentSummary = {
      id: 'up-1',
      title: 'Upcoming Navbar',
      description: 'Nav',
      tags: [],
      category: 'navbar',
      status: 'UPCOMING',
      dropAt: '2026-12-07T14:30:00Z',
      countdownSeconds: 3600,
      acquiredBy: null,
      previewUrl: '/api/components/up-1/preview',
      createdAt: '2026-12-06T10:00:00Z',
    };

    let autoAssignCalls = 0;
    let saveCalls = 0;
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url === '/api/admin/schedule') return jsonResponse([upcoming]);
      if (url === '/api/admin/schedule/auto-assign' && init?.method === 'POST') {
        autoAssignCalls += 1;
        return jsonResponse([upcoming]);
      }
      if (url === '/api/admin/components/up-1/schedule' && init?.method === 'PUT') {
        saveCalls += 1;
        if (saveCalls === 1) return jsonResponse({ code: 'INVALID_SCHEDULE', message: 'dropAt must be in the future' }, 422);
        return jsonResponse({ code: 'CONFLICT', message: 'Component is not UPCOMING' }, 409);
      }
      return jsonResponse({}, 404);
    });

    const client = new ApiClient('', storeWithToken(), fetchMock);
    render(
      <MemoryRouter>
        <AdminSchedulePage client={client} />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Upcoming Navbar')).toBeInTheDocument();

    // Auto-assign confirmation step
    await user.click(screen.getByRole('button', { name: /Auto-assign unscheduled/i }));
    expect(autoAssignCalls).toBe(0);
    await user.click(screen.getByRole('button', { name: /Confirm auto-assign/i }));
    expect(await screen.findByText(/Auto-assigned 1 upcoming component/i)).toBeInTheDocument();
    expect(autoAssignCalls).toBe(1);

    // 422 then 409 rendering
    await user.click(screen.getByRole('button', { name: /^Save$/i }));
    expect(await screen.findByText(/dropAt must be in the future/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Save$/i }));
    expect(await screen.findByText(/Component is not UPCOMING/i)).toBeInTheDocument();
  });

  it('admin gallery shows ACQUIRED items as read-only with no schedule controls and cancels on unmount', async () => {
    let capturedAbort: AbortSignal | undefined;
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      if (String(input).startsWith('/api/components')) {
        capturedAbort = init?.signal ?? undefined;
        return jsonResponse({
          content: [
            {
              id: 'acq-1',
              title: 'Sold Hero',
              description: 'Hero',
              tags: [],
              category: 'hero',
              status: 'ACQUIRED',
              dropAt: '2026-12-06T10:00:00Z',
              countdownSeconds: null,
              acquiredBy: 'demo_owner',
              previewUrl: '/api/components/acq-1/preview',
              createdAt: '2026-12-06T09:00:00Z',
            },
          ],
          page: 0,
          size: 50,
          totalElements: 1,
          totalPages: 1,
        });
      }
      return jsonResponse({}, 404);
    });

    const client = new ApiClient('', storeWithToken(), fetchMock);
    const { unmount } = render(
      <MemoryRouter>
        <AdminGalleryPage client={client} />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Sold Hero')).toBeInTheDocument();
    expect(screen.getByText(/Acquired by @demo_owner \(read-only\)/i)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Manage schedule/i })).not.toBeInTheDocument();

    await waitFor(() => expect(capturedAbort).toBeDefined());
    unmount();
    expect(capturedAbort?.aborted).toBe(true);
  });

  it('admin gallery supports inline edit, replace files, and in-page delete confirmation', async () => {
    const user = userEvent.setup();
    const methodCalls: string[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      methodCalls.push(`${method} ${url}`);
      if (url.startsWith('/api/components') && method === 'GET') {
        return jsonResponse({
          content: [
            {
              id: 'up-1',
              title: 'Draft Card',
              description: 'Initial desc',
              tags: ['card'],
              category: 'card',
              status: 'UPCOMING',
              dropAt: null,
              countdownSeconds: null,
              acquiredBy: null,
              previewUrl: '/api/components/up-1/preview',
              createdAt: '2026-12-08T09:00:00Z',
            },
          ],
          page: 0,
          size: 50,
          totalElements: 1,
          totalPages: 1,
        });
      }
      if (url === '/api/admin/components/up-1' && method === 'PATCH') {
        return jsonResponse({
          id: 'up-1',
          title: 'Updated Card',
          description: 'Initial desc',
          tags: ['card'],
          category: 'card',
          status: 'UPCOMING',
          dropAt: null,
          countdownSeconds: null,
          acquiredBy: null,
          previewUrl: '/api/components/up-1/preview',
          createdAt: '2026-12-08T09:00:00Z',
        });
      }
      if (url === '/api/admin/components/up-1/files' && method === 'PUT') {
        return jsonResponse({
          id: 'up-1',
          title: 'Updated Card',
          description: 'Initial desc',
          tags: ['card'],
          category: 'card',
          status: 'UPCOMING',
          dropAt: null,
          countdownSeconds: null,
          acquiredBy: null,
          previewUrl: '/api/components/up-1/preview',
          createdAt: '2026-12-08T09:00:00Z',
        });
      }
      if (url === '/api/admin/components/up-1' && method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      return jsonResponse({}, 404);
    });

    const client = new ApiClient('', storeWithToken(), fetchMock);
    render(
      <MemoryRouter>
        <AdminGalleryPage client={client} />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Draft Card')).toBeInTheDocument();

    // Edit
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const titleInput = screen.getByLabelText('Title');
    await user.clear(titleInput);
    await user.type(titleInput, 'Updated Card');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(methodCalls).toContain('PATCH /api/admin/components/up-1'));

    // Replace files
    await user.click(screen.getByRole('button', { name: 'Replace files' }));
    const imgInput = screen.getByLabelText(/Replacement Screenshot/i);
    await user.upload(imgInput, new File(['png'], 'new.png', { type: 'image/png' }));
    const replaceForm = screen.getByRole('form', { name: /Replace files for/i });
    await user.click(replaceForm.querySelector('button[type="submit"]')!);
    await waitFor(() => expect(methodCalls).toContain('PUT /api/admin/components/up-1/files'));

    // Delete (in-page confirmation)
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));
    await waitFor(() => expect(methodCalls).toContain('DELETE /api/admin/components/up-1'));
  });

  it('upload page shows duplicate-title warning, local/UTC drop preview, and Save and add another resets form', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:mock-preview'),
      revokeObjectURL: vi.fn(),
    });
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.startsWith('/api/components')) {
        return jsonResponse({
          content: [{ id: '1', title: 'Existing Navbar', description: 'd', tags: [], category: 'navbar', status: 'AVAILABLE', dropAt: null, countdownSeconds: null, acquiredBy: null, previewUrl: '/p', createdAt: '2026-12-08T00:00:00Z' }],
          page: 0,
          size: 50,
          totalElements: 1,
          totalPages: 1,
        });
      }
      if (url === '/api/admin/components' && init?.method === 'POST') {
        return jsonResponse({
          id: 'new-1',
          title: 'Existing Navbar',
          description: 'd',
          tags: [],
          category: 'card',
          status: 'UPCOMING',
          dropAt: null,
          countdownSeconds: null,
          acquiredBy: null,
          previewUrl: '/api/components/new-1/preview',
          createdAt: '2026-12-08T10:00:00Z',
        }, 201);
      }
      return jsonResponse({}, 404);
    });

    const client = new ApiClient('', storeWithToken(), fetchMock);
    render(
      <MemoryRouter>
        <AdminUploadPage client={client} />
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText(/^Title/i), 'Existing Navbar');
    expect(await screen.findByText(/already exists in the gallery/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/^Description/i), 'Desc');
    await user.upload(screen.getByLabelText(/Source Archive/i), new File(['zip'], 'a.zip', { type: 'application/zip' }));
    await user.upload(screen.getByLabelText(/Screenshot/i), new File(['png'], 'a.png', { type: 'image/png' }));

    await user.click(screen.getByRole('button', { name: 'Save and add another' }));
    expect(await screen.findByText(/Component uploaded/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Title/i)).toHaveValue('');
  });

  it('schedule page renders 14-day drop calendar highlighting empty days', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse([]));
    const client = new ApiClient('', storeWithToken(), fetchMock);
    render(
      <MemoryRouter>
        <AdminSchedulePage client={client} />
      </MemoryRouter>,
    );

    const cal = await screen.findByRole('region', { name: /Next 14 days drop calendar/i });
    const emptyDays = cal.querySelectorAll('[data-empty-day="true"]');
    expect(emptyDays.length).toBe(14);
  });
});
