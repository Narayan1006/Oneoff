import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthProvider';
import { useAuth } from './auth/authContext';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';

function HomePlaceholder() {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return <p className="py-12 text-center text-sm text-ink-muted">Loading session…</p>;
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  return (
    <section className="mx-auto mt-12 max-w-2xl rounded-xl border border-border bg-surface-elevated p-8">
      <p className="font-mono text-xs uppercase tracking-wider text-ink-muted">Authenticated Session</p>
      <h1 className="mt-2 text-2xl font-semibold text-ink">Welcome, @{user.handle}</h1>
      <p className="mt-2 text-sm text-ink-muted">
        Role: <span className="font-mono text-ink">{user.role}</span>. Drop feed and detail screens arrive in Step 2.
      </p>
    </section>
  );
}

function TopBar() {
  const { user, logout } = useAuth();
  return (
    <header className="border-b border-border bg-surface-elevated">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
        <Link to="/" className="font-mono text-base font-semibold tracking-tight text-ink">
          OneOff
        </Link>
        <nav className="flex items-center gap-4 text-sm">
          {user ? (
            <>
              <span className="font-mono text-ink-muted">@{user.handle}</span>
              <button
                type="button"
                onClick={() => void logout()}
                className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-surface-muted"
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="text-ink-muted hover:text-ink">
                Sign in
              </Link>
              <Link
                to="/register"
                className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink hover:bg-accent-hover"
              >
                Register
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

export function AppRoutes() {
  return (
    <div className="min-h-screen bg-surface text-ink">
      <TopBar />
      <main className="mx-auto max-w-5xl px-4 pb-16">
        <Routes>
          <Route path="/" element={<HomePlaceholder />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
}
