import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/authContext';
import { AuthPreviewPanel } from './LoginPage';

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const fromState = (location.state as { from?: { pathname: string; search?: string } } | null)?.from;
  const queryRedirect = searchParams.get('redirect');
  const safeQueryRedirect = queryRedirect && queryRedirect.startsWith('/') ? queryRedirect : null;
  const redirectTo = safeQueryRedirect ?? (fromState ? `${fromState.pathname}${fromState.search ?? ''}` : '/');

  const [email, setEmail] = useState('');
  const [handle, setHandle] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const trimmedEmail = email.trim();
    const trimmedHandle = handle.trim();

    if (!trimmedEmail || !trimmedHandle || !password) {
      setError('All fields are required.');
      return;
    }
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(trimmedHandle)) {
      setError('Handle must be 3–20 characters (letters, numbers, underscores).');
      return;
    }
    if (password.length < 8 || password.length > 128) {
      setError('Password must be between 8 and 128 characters.');
      return;
    }

    setSubmitting(true);
    try {
      await register({ email: trimmedEmail, handle: trimmedHandle, password });
      navigate(redirectTo, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        if ((err.status === 429 || err.status === 503) && err.retryAfterSeconds) {
          setError(`${err.message} Retry in ${err.retryAfterSeconds}s.`);
        } else {
          setError(err.message);
        }
      } else {
        setError('Unable to create account right now. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid min-h-[640px] border-b border-ink lg:grid-cols-[0.9fr_1.1fr]">
      <section className="flex items-center py-10 lg:border-r lg:border-ink lg:py-16 lg:pr-14">
        <div className="w-full max-w-[460px]">
          <p className="mb-4 font-mono text-[10px] uppercase tracking-[0.15em] text-ink-muted">
            Membership / 02
          </p>
          <h1 className="text-4xl font-semibold leading-[0.98] tracking-[-0.055em] text-ink sm:text-5xl">
            Create your{' '}
            <span className="whitespace-nowrap">
              <span className="marker-highlight font-serif font-normal italic">OneOff</span> account
            </span>
          </h1>
          <p className="mt-4 max-w-sm text-sm leading-6 text-ink-muted">
            Pick a public handle shown when you acquire a component.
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
              <label htmlFor="reg-email" className="block text-sm font-medium text-ink">
                Email
              </label>
              <input
                id="reg-email"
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
              <label htmlFor="reg-handle" className="block text-sm font-medium text-ink">
                Handle
              </label>
              <input
                id="reg-handle"
                type="text"
                autoComplete="username"
                required
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                className="mt-1.5 w-full rounded-[12px] border border-control-border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted"
                placeholder="narayan_dev"
              />
            </div>

            <div>
              <label htmlFor="reg-password" className="block text-sm font-medium text-ink">
                Password
              </label>
              <input
                id="reg-password"
                type="password"
                autoComplete="new-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1.5 w-full rounded-[12px] border border-control-border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted"
                placeholder="At least 8 characters"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-full bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition hover:bg-accent-hover disabled:opacity-50"
            >
              {submitting ? 'Creating account…' : 'Create account'}
            </button>
          </form>

          <p className="mt-6 text-sm text-ink-muted">
            Already have an account?{' '}
            <Link to="/login" className="font-semibold text-ink underline decoration-accent-detail decoration-2 underline-offset-4">
              Sign in
            </Link>
          </p>
        </div>
      </section>

      <AuthPreviewPanel />
    </div>
  );
}
