import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthProvider';
import { useAuth } from './auth/authContext';
import { ActiveHoldBanner } from './components/ActiveHoldBanner';
import { AdminRoute } from './components/AdminRoute';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AdminGalleryPage } from './pages/AdminGalleryPage';
import { AdminSchedulePage } from './pages/AdminSchedulePage';
import { AdminUploadPage } from './pages/AdminUploadPage';
import { ComponentDetailPage } from './pages/ComponentDetailPage';
import { DropFeedPage } from './pages/DropFeedPage';
import { LoginPage } from './pages/LoginPage';
import { MyClaimsPage } from './pages/MyClaimsPage';
import { MyComponentsPage } from './pages/MyComponentsPage';
import { RegisterPage } from './pages/RegisterPage';

function TopBar() {
  const { user, logout } = useAuth();
  return (
    <header className="border-b border-border bg-surface-elevated">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4">
        <Link
          to="/"
          className="font-mono text-base font-semibold tracking-tight text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          OneOff
        </Link>
        <nav aria-label="Primary navigation" className="flex flex-wrap items-center gap-3 text-sm sm:gap-4">
          {user ? (
            <>
              <Link
                to="/me/claims"
                className="text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                My Claims
              </Link>
              <Link
                to="/me/components"
                className="text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                My Components
              </Link>
              {user.role === 'ADMIN' && (
                <Link
                  to="/admin"
                  className="text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Admin
                </Link>
              )}
              <span className="font-mono text-ink-muted">@{user.handle}</span>
              <button
                type="button"
                onClick={() => void logout()}
                className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Sign in
              </Link>
              <Link
                to="/register"
                className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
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
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:rounded focus:bg-accent focus:px-3 focus:py-1.5 focus:text-xs focus:text-accent-ink"
      >
        Skip to content
      </a>
      <TopBar />
      <ActiveHoldBanner />
      <main id="main-content" className="mx-auto max-w-5xl px-4 pb-16">
        <Routes>
          <Route path="/" element={<DropFeedPage />} />
          <Route path="/components/:id" element={<ComponentDetailPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route
            path="/me/claims"
            element={
              <ProtectedRoute>
                <MyClaimsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/me/components"
            element={
              <ProtectedRoute>
                <MyComponentsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin"
            element={
              <AdminRoute>
                <AdminGalleryPage />
              </AdminRoute>
            }
          />
          <Route
            path="/admin/upload"
            element={
              <AdminRoute>
                <AdminUploadPage />
              </AdminRoute>
            }
          />
          <Route
            path="/admin/schedule"
            element={
              <AdminRoute>
                <AdminSchedulePage />
              </AdminRoute>
            }
          />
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
