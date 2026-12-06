import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/authContext';

export function NotAllowedView() {
  return (
    <section
      aria-labelledby="not-allowed-heading"
      className="mx-auto mt-12 max-w-lg rounded-xl border border-danger/20 bg-danger-bg p-8 text-center"
    >
      <h1 id="not-allowed-heading" className="text-xl font-semibold text-danger">
        Not allowed
      </h1>
      <p className="mt-2 text-sm text-ink-muted">
        Administrator privileges are required to access this page.
      </p>
      <Link
        to="/"
        className="mt-5 inline-block rounded-lg bg-accent px-4 py-2 text-xs font-medium text-accent-ink hover:bg-accent-hover"
      >
        Return to drops
      </Link>
    </section>
  );
}

export function AdminRoute({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <p className="py-12 text-center text-sm text-ink-muted">Checking session…</p>;
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (user.role !== 'ADMIN') {
    return <NotAllowedView />;
  }

  return <>{children}</>;
}
