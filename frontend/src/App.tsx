import { useEffect, useRef, useState } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from './auth/AuthProvider';
import { useAuth } from './auth/authContext';
import { ActiveHoldBanner } from './components/ActiveHoldBanner';
import { AdminRoute } from './components/AdminRoute';
import { ProtectedRoute } from './components/ProtectedRoute';
import { SessionExpiredBanner } from './components/SessionExpiredBanner';
import { ToastProvider } from './components/ToastProvider';
import { AdminGalleryPage } from './pages/AdminGalleryPage';
import { AdminSchedulePage } from './pages/AdminSchedulePage';
import { AdminUploadPage } from './pages/AdminUploadPage';
import { ComponentDetailPage } from './pages/ComponentDetailPage';
import { DropFeedPage } from './pages/DropFeedPage';
import { LoginPage } from './pages/LoginPage';
import { MyClaimsPage } from './pages/MyClaimsPage';
import { MyComponentsPage } from './pages/MyComponentsPage';
import { NotFoundPage } from './pages/NotFoundPage';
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
      className={`sticky top-0 z-30 border-b border-ink transition-colors ${
        scrolled ? 'bg-surface/94 backdrop-blur-md' : 'bg-surface'
      }`}
    >
      <div className="mx-auto max-w-[1440px] px-5 sm:px-8 lg:px-10">
        <div className="grid h-16 grid-cols-[1fr_auto] items-center md:grid-cols-3">
          <Link to="/" className="justify-self-start text-2xl font-semibold tracking-[-0.025em] text-ink">
            OneOff<span className="text-accent-detail">.</span>
          </Link>

          <p className="hidden justify-self-center text-xs text-ink-muted md:block">
            One component. One owner.
          </p>

          <div className="hidden items-center justify-self-end gap-4 md:flex">
            {isLoading ? (
              <span className="text-xs text-ink-muted" aria-hidden="true">
                …
              </span>
            ) : user ? (
              <>
                <span className="border-l border-border pl-5 font-serif text-lg italic text-ink">
                  @{user.handle}
                </span>
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="rounded-full border border-control-border bg-surface-elevated px-4 py-1.5 text-xs font-semibold text-ink transition hover:bg-surface-muted"
                >
                  Sign out
                </button>
              </>
            ) : (
              <>
                <Link to="/login" className="text-sm font-semibold text-ink hover:text-accent-detail">
                  Sign in
                </Link>
                <Link
                  to="/register"
                  className="rounded-full bg-accent px-5 py-2.5 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover"
                >
                  Register
                </Link>
              </>
            )}
          </div>

          <button
            ref={menuButtonRef}
            type="button"
            aria-expanded={menuOpen}
            aria-controls="mobile-nav-sheet"
            onClick={() => setMenuOpen(true)}
            className="justify-self-end rounded-xl border border-control-border bg-surface-elevated px-3.5 py-1.5 text-xs font-semibold text-ink md:hidden"
          >
            Menu
          </button>
        </div>

        <div className="hidden h-10 items-center justify-between border-t border-border md:flex">
          <nav aria-label="Primary navigation" className="flex items-center gap-7">
            <Link
              to="/"
              className={`text-xs uppercase tracking-[0.08em] ${
                location.pathname === '/' ? 'font-semibold text-ink' : 'text-ink-muted hover:text-ink'
              }`}
            >
              Drops
            </Link>
            {user && (
              <>
                <Link
                  to="/me/claims"
                  className={`text-xs uppercase tracking-[0.08em] ${
                    location.pathname === '/me/claims' ? 'font-semibold text-ink' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  My Claims
                </Link>
                <Link
                  to="/me/components"
                  className={`text-xs uppercase tracking-[0.08em] ${
                    location.pathname === '/me/components' ? 'font-semibold text-ink' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  My Components
                </Link>
                {user.role === 'ADMIN' && (
                  <Link
                    to="/admin"
                    className={`text-xs uppercase tracking-[0.08em] ${
                      location.pathname.startsWith('/admin') ? 'font-semibold text-ink' : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Admin
                  </Link>
                )}
              </>
            )}
          </nav>
          <span className="font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">
            Single-owner archive
          </span>
        </div>
      </div>

      {menuOpen && (
        <div className="fixed inset-0 z-50 bg-ink/20 md:hidden">
          <div
            ref={sheetRef}
            id="mobile-nav-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
            className="flex h-full w-full flex-col justify-between bg-surface p-5"
          >
            <div className="flex h-14 items-center justify-between border-b border-border">
              <span className="text-xl font-semibold tracking-[-0.025em] text-ink">
                OneOff<span className="text-accent-detail">.</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  menuButtonRef.current?.focus();
                }}
                className="rounded-xl border border-control-border bg-surface-elevated px-4 py-2 text-xs font-semibold text-ink"
              >
                Close
              </button>
            </div>
            <nav aria-label="Mobile links" className="flex flex-1 flex-col justify-center">
              <Link
                to="/"
                onClick={() => setMenuOpen(false)}
                className="grid grid-cols-[44px_1fr] items-baseline border-b border-ink py-5 text-3xl font-semibold tracking-[-0.02em] text-ink"
              >
                <span className="font-mono text-xs text-ink-muted">01</span>
                Drops
              </Link>
              {user && (
                <>
                  <Link
                    to="/me/claims"
                    onClick={() => setMenuOpen(false)}
                    className="grid grid-cols-[44px_1fr] items-baseline border-b border-ink py-5 text-3xl font-semibold tracking-[-0.02em] text-ink"
                  >
                    <span className="font-mono text-xs text-ink-muted">02</span>
                    My Claims
                  </Link>
                  <Link
                    to="/me/components"
                    onClick={() => setMenuOpen(false)}
                    className="grid grid-cols-[44px_1fr] items-baseline border-b border-ink py-5 text-3xl font-semibold tracking-[-0.02em] text-ink"
                  >
                    <span className="font-mono text-xs text-ink-muted">03</span>
                    My Components
                  </Link>
                  {user.role === 'ADMIN' && (
                    <Link
                      to="/admin"
                      onClick={() => setMenuOpen(false)}
                      className="grid grid-cols-[44px_1fr] items-baseline border-b border-ink py-5 text-3xl font-semibold tracking-[-0.02em] text-ink"
                    >
                      <span className="font-mono text-xs text-ink-muted">04</span>
                      Admin
                    </Link>
                  )}
                </>
              )}
            </nav>
            <div className="border-t border-border pt-4">
              {isLoading ? null : user ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="font-serif text-lg italic text-ink">@{user.handle}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      void logout();
                    }}
                    className="rounded-full border border-control-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink"
                  >
                    Sign out
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <Link
                    to="/login"
                    onClick={() => setMenuOpen(false)}
                    className="rounded-xl border border-control-border bg-surface-elevated py-3 text-center text-sm font-semibold text-ink"
                  >
                    Sign in
                  </Link>
                  <Link
                    to="/register"
                    onClick={() => setMenuOpen(false)}
                    className="rounded-full bg-accent py-3 text-center text-sm font-semibold text-accent-ink"
                  >
                    Register
                  </Link>
                </div>
              )}
            </div>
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
    <ToastProvider>
      <div className="min-h-screen overflow-x-hidden bg-surface text-ink">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-full focus:bg-accent focus:px-4 focus:py-1.5 focus:text-xs focus:font-semibold focus:text-accent-ink"
        >
          Skip to content
        </a>
        <TopBar />
        <SessionExpiredBanner />
        <ActiveHoldBanner />
      <main ref={mainRef} id="main-content" tabIndex={-1} className="mx-auto max-w-[1440px] px-5 pb-36 outline-none sm:px-8 sm:pb-28 lg:px-10">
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
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
      </div>
    </ToastProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
}
