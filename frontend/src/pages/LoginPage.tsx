import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { apiClient, ApiError } from '../api/client';
import type { ComponentSummary } from '../api/types';
import { useAuth } from '../auth/authContext';

function AuthPreviewPanel() {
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
    <aside className="hidden md:col-span-6 md:block" aria-label="Featured drop preview">
      <div className="rounded-[20px] border border-border bg-surface-elevated p-6">
        <div className="aspect-[4/3] w-full overflow-hidden rounded-[14px] border border-border bg-surface">
          {sample ? (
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
        <div className="mt-4 flex items-center justify-between gap-3">
          <p className="text-sm font-medium text-ink">
            {sample ? sample.title : 'Curated React + Tailwind drops'}
          </p>
          {sample && (
            <span className="rounded-full border border-border px-2.5 py-0.5 font-mono text-xs text-ink-muted">
              {sample.category}
            </span>
          )}
        </div>
        <p className="mt-1.5 text-sm text-ink-muted">Every component has exactly one owner.</p>
      </div>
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
      await login({ email: email.trim(), password });
      navigate(redirectTo, { replace: true });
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
    <div className="mx-auto grid max-w-5xl grid-cols-1 items-center gap-10 pt-12 md:grid-cols-12 md:pt-16">
      <div className="mx-auto w-full max-w-md md:col-span-6 md:mx-0">
        <div className="rounded-[20px] border border-border bg-surface-elevated p-8">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            Sign in to{' '}
            <span className="marker-highlight whitespace-nowrap font-serif text-[1.08em] font-normal italic">
              OneOff
            </span>
          </h1>
          <p className="mt-1.5 text-sm text-ink-muted">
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

          <p className="mt-6 text-center text-sm text-ink-muted">
            New here?{' '}
            <Link to="/register" className="font-medium text-ink underline underline-offset-4">
              Create an account
            </Link>
          </p>
        </div>
      </div>

      <AuthPreviewPanel />
    </div>
  );
}
