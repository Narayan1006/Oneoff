import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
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
  const { user, isLoading, logout } = useAuth();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const location = useLocation();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  // Focus trap + Esc to close + focus return for mobile sheet menu
  useEffect(() => {
    if (!menuOpen) return;
    const sheet = sheetRef.current;
    const trigger = menuButtonRef.current;
    if (!sheet) return;

    const focusables = sheet.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    focusables[0]?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMenuOpen(false);
        trigger?.focus();
        return;
      }
      if (e.key === 'Tab' && focusables.length > 0) {
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  return (
    <header
      className={`sticky top-0 z-30 border-b border-border transition-colors ${
        scrolled ? 'bg-surface/85 backdrop-blur-sm' : 'bg-surface'
      }`}
    >
      <div className="mx-auto flex h-16 max-w-[1080px] items-center justify-between gap-4 px-5">
        <Link to="/" className="text-lg font-semibold tracking-tight text-ink">
          OneOff
        </Link>

        <nav aria-label="Primary navigation" className="hidden items-center gap-6 text-sm md:flex">
          <Link to="/" className="text-ink-muted hover:text-ink">
            Drops
          </Link>
          {isLoading ? (
            <span className="text-xs text-ink-muted" aria-hidden="true">
              …
            </span>
          ) : user ? (
            <>
              <Link to="/me/claims" className="text-ink-muted hover:text-ink">
                My Claims
              </Link>
              <Link to="/me/components" className="text-ink-muted hover:text-ink">
                My Components
              </Link>
              {user.role === 'ADMIN' && (
                <Link to="/admin" className="text-ink-muted hover:text-ink">
                  Admin
                </Link>
              )}
              <span className="font-serif text-lg italic text-ink">@{user.handle}</span>
              <button
                type="button"
                onClick={() => void logout()}
                className="rounded-full border border-border bg-surface-elevated px-4 py-1.5 text-xs font-medium text-ink transition hover:bg-surface-muted"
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
                className="rounded-full bg-accent px-4 py-2 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover"
              >
                Register
              </Link>
            </>
          )}
        </nav>

        <button
          ref={menuButtonRef}
          type="button"
          aria-expanded={menuOpen}
          aria-controls="mobile-nav-sheet"
          onClick={() => setMenuOpen(true)}
          className="rounded-[12px] border border-border bg-surface-elevated px-3.5 py-1.5 text-xs font-medium text-ink md:hidden"
        >
          Menu
        </button>
      </div>

      {menuOpen && (
        <div className="fixed inset-0 z-50 bg-ink/20 md:hidden">
          <div
            ref={sheetRef}
            id="mobile-nav-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
            className="ml-auto flex h-full w-72 flex-col gap-5 border-l border-border bg-surface p-6"
          >
            <div className="flex items-center justify-between border-b border-border pb-4">
              <span className="text-base font-semibold text-ink">OneOff</span>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  menuButtonRef.current?.focus();
                }}
                className="rounded-[12px] border border-border px-3 py-1 text-xs font-medium text-ink"
              >
                Close
              </button>
            </div>
            <nav aria-label="Mobile links" className="flex flex-col gap-4 text-base">
              <Link to="/" onClick={() => setMenuOpen(false)} className="text-ink">
                Drops
              </Link>
              {isLoading ? (
            <span className="text-xs text-ink-muted" aria-hidden="true">
              …
            </span>
          ) : user ? (
                <>
                  <Link to="/me/claims" onClick={() => setMenuOpen(false)} className="text-ink">
                    My Claims
                  </Link>
                  <Link to="/me/components" onClick={() => setMenuOpen(false)} className="text-ink">
                    My Components
                  </Link>
                  {user.role === 'ADMIN' && (
                    <Link to="/admin" onClick={() => setMenuOpen(false)} className="text-ink">
                      Admin
                    </Link>
                  )}
                  <span className="font-serif text-lg italic text-ink-muted">@{user.handle}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      void logout();
                    }}
                    className="mt-2 rounded-full border border-border bg-surface-elevated px-4 py-2 text-sm font-medium text-ink"
                  >
                    Sign out
                  </button>
                </>
              ) : (
                <>
                  <Link to="/login" onClick={() => setMenuOpen(false)} className="text-ink">
                    Sign in
                  </Link>
                  <Link
                    to="/register"
                    onClick={() => setMenuOpen(false)}
                    className="rounded-full bg-accent px-4 py-2.5 text-center text-sm font-semibold text-accent-ink"
                  >
                    Register
                  </Link>
                </>
              )}
            </nav>
          </div>
        </div>
      )}
    </header>
  );
}

export function AppRoutes() {
  const location = useLocation();
  const mainRef = useRef<HTMLElement | null>(null);
  const prevPathRef = useRef(location.pathname);

  useEffect(() => {
    if (prevPathRef.current === location.pathname) return;
    prevPathRef.current = location.pathname;
    const heading = mainRef.current?.querySelector<HTMLElement>('h1');
    if (heading) {
      heading.setAttribute('tabindex', '-1');
      heading.classList.add('outline-none');
      heading.focus({ preventScroll: true });
    } else {
      mainRef.current?.focus({ preventScroll: true });
    }
  }, [location.pathname]);

  return (
    <div className="min-h-screen bg-surface text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-full focus:bg-accent focus:px-4 focus:py-1.5 focus:text-xs focus:font-semibold focus:text-accent-ink"
      >
        Skip to content
      </a>
      <TopBar />
      <ActiveHoldBanner />
      <main ref={mainRef} id="main-content" tabIndex={-1} className="mx-auto max-w-[1080px] px-5 pb-28 outline-none">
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
