import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { AuthProvider } from './auth/AuthProvider';
import { apiClient, createInMemoryTokenStore } from './api/client';
import { OutageRetryState } from './components/OutageRetryState';
import { ToastProvider } from './components/ToastProvider';
import { useToast } from './components/toastContext';

function ToastHarness() {
  const { showToast } = useToast();
  return (
    <div>
      <button type="button" onClick={() => showToast({ kind: 'success', message: 'Hold placed.' })}>
        Trigger success
      </button>
      <button type="button" onClick={() => showToast({ kind: 'error', message: 'Network outage.' })}>
        Trigger error
      </button>
    </div>
  );
}

describe('Utility screens & resilience states', () => {
  it('renders 404 page on unknown routes instead of redirecting', async () => {
    const store = createInMemoryTokenStore();
    vi.spyOn(apiClient, 'refreshSession').mockResolvedValue(false);

    render(
      <MemoryRouter initialEntries={['/does-not-exist']}>
        <AuthProvider tokenStore={store}>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: /This edition isn't in the archive/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Return to drops/i })).toHaveAttribute('href', '/');
  });

  it('shows session-expired notice on auth failure and preserves redirect back after login', async () => {
    const store = createInMemoryTokenStore({
      accessToken: 'tok-1',
      tokenType: 'Bearer',
      expiresInSeconds: 900,
    });
    vi.spyOn(apiClient, 'me').mockResolvedValue({
      id: 'u1',
      handle: 'alice',
      role: 'MEMBER',
    });
    vi.spyOn(apiClient, 'getMyQuota').mockResolvedValue({
      used: 0,
      limit: 3,
      nextSlotOpensAt: null,
      activeHold: null,
    });
    vi.spyOn(apiClient, 'getComponent').mockResolvedValue({
      id: 'c1',
      title: 'Bento feature grid',
      description: 'Grid layout',
      category: 'card',
      tags: ['grid'],
      status: 'AVAILABLE',
      dropAt: '2026-12-08T10:00:00Z',
      countdownSeconds: null,
      previewUrl: '/api/components/c1/preview',
      acquiredBy: null,
      createdAt: '2026-12-08T09:00:00Z',
    });

    let capturedAuthFailure: (() => void) | undefined;
    const origSet = apiClient.setOnAuthFailure.bind(apiClient);
    vi.spyOn(apiClient, 'setOnAuthFailure').mockImplementation((cb) => {
      capturedAuthFailure = cb;
      origSet(cb);
    });

    render(
      <MemoryRouter initialEntries={['/components/c1']}>
        <AuthProvider tokenStore={store}>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    await screen.findByRole('heading', { name: /Bento feature grid/i });
    expect(capturedAuthFailure).toBeTypeOf('function');

    act(() => {
      capturedAuthFailure?.();
    });

    const banner = await screen.findByRole('alert', { name: /Session expired/i });
    expect(banner).toHaveTextContent(/Your session has expired/i);
    const signInLink = within(banner).getByRole('link', { name: 'Sign in' });
    expect(signInLink).toHaveAttribute('href', '/login?redirect=%2Fcomponents%2Fc1');
  });

  it('renders OutageRetryState and invokes retry callback', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();

    render(<OutageRetryState title="Service unavailable" message="Could not reach server." onRetry={onRetry} />);

    expect(screen.getByRole('alert')).toHaveTextContent(/Could not reach server/i);
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders aria-live toasts for success and error and supports dismiss', async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <ToastHarness />
      </ToastProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Trigger success' }));
    expect(screen.getByRole('status')).toHaveTextContent('Hold placed.');

    await user.click(screen.getByRole('button', { name: 'Trigger error' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Network outage.');

    const closeButtons = screen.getAllByRole('button', { name: 'Dismiss notification' });
    await user.click(closeButtons[0]);
    await waitFor(() => {
      expect(screen.queryByText('Hold placed.')).not.toBeInTheDocument();
    });
  });
});
