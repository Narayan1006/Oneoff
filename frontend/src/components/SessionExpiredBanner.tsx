import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/authContext';

export function SessionExpiredBanner() {
  const { sessionExpired, user, dismissSessionExpired } = useAuth();
  const location = useLocation();

  if (!sessionExpired || user || location.pathname === '/register') {
    return null;
  }

  const returnTo = `${location.pathname}${location.search}`;
  const loginHref = `/login?redirect=${encodeURIComponent(returnTo)}`;

  return (
    <div
      role="alert"
      aria-label="Session expired"
      className="border-b border-ink bg-accent-tint px-5 py-3 text-sm text-ink sm:px-8 lg:px-10"
    >
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3">
        <p className="font-medium text-ink">
          Your session has expired. Sign in again to continue where you left off.
        </p>
        <div className="flex items-center gap-2">
          {location.pathname !== '/login' && (
            <Link
              to={loginHref}
              className="rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover"
            >
              Sign in
            </Link>
          )}
          <button
            type="button"
            onClick={dismissSessionExpired}
            className="rounded-full border border-control-border bg-surface-elevated px-3.5 py-1.5 text-xs font-medium text-ink hover:bg-surface"
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
}
