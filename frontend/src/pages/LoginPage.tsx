import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { apiClient, ApiError } from '../api/client';
import type { ComponentSummary } from '../api/types';
import { useAuth } from '../auth/authContext';

export function AuthPreviewPanel() {
  const [sample, setSample] = useState<ComponentSummary | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    apiClient
      .listComponents({ status: 'AVAILABLE', size: 1, signal: controller.signal })
      .then((res) => {
        if (res.content.length > 0) setSample(res.content[0]);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  return (
    <aside
      className="relative hidden overflow-hidden bg-accent-tint p-10 lg:flex lg:flex-col lg:justify-between"
      aria-label="Featured drop preview"
    >
      <div className="flex items-start justify-between">
        <span className="font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">
          Today’s live edition
        </span>
        {sample && (
          <span className="rounded-full border border-border bg-surface-elevated px-2.5 py-0.5 font-mono text-xs uppercase text-ink-muted">
            {sample.category}
          </span>
        )}
      </div>

      <div className="mx-auto w-full max-w-[500px]">
        <div className="-rotate-2 overflow-hidden rounded-[20px] border border-border bg-surface-elevated shadow-[var(--shadow-soft)]">
          <div className="aspect-[4/3] w-full bg-surface">
            {sample && sample.previewUrl ? (
              <img
                src={apiClient.getPreviewUrl(sample.previewUrl)}
                alt={`${sample.title} watermarked preview`}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-surface-muted px-6 text-center text-sm text-ink-muted">
                Live component drop preview
              </div>
            )}
          </div>
        </div>
        <p className="mt-10 max-w-md text-3xl font-semibold leading-[1.04] tracking-[-0.015em] text-ink">
          Every component has exactly{' '}
          <span className="font-serif font-normal italic">one owner.</span>
        </p>
      </div>

      <p className="text-xs leading-5 text-ink-muted">
        Watermarked public preview imagery. Component source remains private.
      </p>
    </aside>
  );
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const fromState = (location.state as { from?: { pathname: string; search?: string } } | null)?.from;
  const queryRedirect = searchParams.get('redirect');
  const safeQueryRedirect = queryRedirect && queryRedirect.startsWith('/') ? queryRedirect : null;
  const redirectTo = safeQueryRedirect ?? (fromState ? `${fromState.pathname}${fromState.search ?? ''}` : '/');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('Please enter your email and password.');
      return;
    }
    setSubmitting(true);
    try {
      const loggedInUser = await login({ email: email.trim(), password });
      const hasExplicitRedirect = Boolean(safeQueryRedirect || fromState);
      const destination = hasExplicitRedirect
        ? redirectTo
        : loggedInUser.role === 'ADMIN'
          ? '/admin'
          : '/';
      navigate(destination, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        if ((err.status === 429 || err.status === 503) && err.retryAfterSeconds) {
          setError(`${err.message} Retry in ${err.retryAfterSeconds}s.`);
        } else {
          setError(err.message);
        }
      } else {
        setError('Unable to sign in right now. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid min-h-[640px] border-b border-ink lg:grid-cols-[0.9fr_1.1fr]">
      <section className="flex items-center py-10 lg:border-r lg:border-ink lg:py-16 lg:pr-14">
        <div className="w-full max-w-[460px]">
          <p className="mb-4 font-mono text-xs uppercase tracking-[0.15em] text-ink-muted">
            Member access / 01
          </p>
          <h1 className="text-4xl font-semibold leading-[0.98] tracking-[-0.02em] text-ink sm:text-5xl">
            Sign in to{' '}
            <span className="marker-highlight whitespace-nowrap font-serif font-normal italic">
              OneOff
            </span>
          </h1>
          <p className="mt-4 max-w-sm text-sm leading-6 text-ink-muted">
            Every component has exactly one owner.
          </p>

          {error && (
            <div
              role="alert"
              className="mt-5 rounded-[12px] border border-danger/20 bg-danger-bg px-4 py-3 text-sm text-danger"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            <div>
              <label htmlFor="login-email" className="block text-sm font-medium text-ink">
                Email
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1.5 w-full rounded-[12px] border border-control-border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted"
                placeholder="you@example.com"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block text-sm font-medium text-ink">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1.5 w-full rounded-[12px] border border-control-border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted"
                placeholder="••••••••"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-full bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition hover:bg-accent-hover disabled:opacity-50"
            >
              {submitting ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <p className="mt-6 text-sm text-ink-muted">
            New here?{' '}
            <Link to="/register" className="font-semibold text-ink underline decoration-accent-detail decoration-2 underline-offset-4">
              Create an account
            </Link>
          </p>
        </div>
      </section>

      <AuthPreviewPanel />
    </div>
  );
}
