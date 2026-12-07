import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { apiClient, type ApiClient } from '../api/client';
import { mapApiError, type MappedErrorInfo } from '../api/errors';
import { useAuth } from '../auth/authContext';
import { Countdown } from '../components/Countdown';
import { useAbortableQuery } from '../hooks/useAbortableQuery';

interface ComponentDetailPageProps {
  client?: ApiClient;
}

function formatLocalDateTime(iso: string | null): string {
  if (!iso) return 'TBA';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'TBA';
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function QuotaDots({ used, limit }: { used: number; limit: number }) {
  return (
    <span className="inline-flex items-center gap-1.5" aria-hidden="true">
      {Array.from({ length: limit }).map((_, idx) => (
        <span
          key={idx}
          className={`h-2.5 w-2.5 rounded-full border ${
            idx < used ? 'border-accent-detail bg-accent' : 'border-border bg-surface'
          }`}
        />
      ))}
    </span>
  );
}

export function ComponentDetailPage({ client = apiClient }: ComponentDetailPageProps) {
  const { id = '' } = useParams<{ id: string }>();
  const location = useLocation();
  const { user, quota, refreshQuota } = useAuth();

  const { data: item, isLoading, error, retry } = useAbortableQuery(
    (signal) => client.getComponent(id, signal),
    [client, id],
  );

  const [countdownHitZero, setCountdownHitZero] = useState<boolean>(false);
  const [holdPending, setHoldPending] = useState<boolean>(false);
  const [holdSuccess, setHoldSuccess] = useState<string | null>(null);
  const [holdError, setHoldError] = useState<MappedErrorInfo | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(0);

  const backoffAttemptRef = useRef<number>(0);
  const statusRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef<boolean>(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setCountdownHitZero(false);
    backoffAttemptRef.current = 0;
  }, [id]);

  useEffect(() => {
    if (!countdownHitZero || !item || item.status !== 'UPCOMING') {
      return;
    }
    const delays = [1500, 3000, 5000];
    const delay = delays[Math.min(backoffAttemptRef.current, delays.length - 1)];
    const timer = window.setTimeout(() => {
      backoffAttemptRef.current += 1;
      retry();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [countdownHitZero, item, retry]);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setTimeout(() => {
      if (mountedRef.current) setCooldownSeconds((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [cooldownSeconds]);

  useEffect(() => {
    if ((holdSuccess || holdError) && statusRef.current) {
      statusRef.current.focus();
    }
  }, [holdSuccess, holdError]);

  const handleReachZero = useCallback(() => {
    setCountdownHitZero(true);
    retry();
  }, [retry]);

  async function handleHold() {
    if (!item || holdPending || cooldownSeconds > 0) return;
    setHoldPending(true);
    setHoldError(null);
    setHoldSuccess(null);

    try {
      await client.placeHold(item.id);
      if (!mountedRef.current) return;
      await refreshQuota();
      retry();
      if (!mountedRef.current) return;
      setHoldSuccess('Hold placed for 10 minutes. Confirm or cancel in the banner below.');
    } catch (err) {
      if (!mountedRef.current) return;
      const mapped = mapApiError(err);
      setHoldError(mapped);
      if (mapped.retryAfterSeconds) {
        setCooldownSeconds(mapped.retryAfterSeconds);
      }
      if (err && typeof err === 'object' && 'code' in err && (err as { code: string }).code === 'COMPONENT_UNAVAILABLE') {
        retry();
      }
    } finally {
      if (mountedRef.current) setHoldPending(false);
    }
  }

  if (isLoading && !item) {
    return (
      <div className="space-y-8 pt-10" aria-label="Loading component details">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
          <div className="aspect-[4/3] animate-pulse rounded-[20px] bg-surface-muted md:col-span-7" />
          <div className="space-y-4 md:col-span-5">
            <div className="h-8 w-2/3 animate-pulse rounded bg-surface-muted" />
            <div className="h-24 w-full animate-pulse rounded bg-surface-muted" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !item) {
    return (
      <div className="mx-auto max-w-xl pt-16">
        <div role="alert" className="rounded-[20px] border border-danger/20 bg-danger-bg p-8 text-sm text-danger">
          <p className="text-base font-medium">Could not load this component.</p>
          <div className="mt-5 flex gap-3">
            <button
              type="button"
              onClick={retry}
              className="rounded-full bg-accent px-5 py-2 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
            >
              Retry
            </button>
            <Link to="/" className="rounded-full border border-border bg-surface-elevated px-5 py-2 text-xs font-medium text-ink">
              Back to drops
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const canHold = Boolean(user) && item.status === 'AVAILABLE' && !holdPending && cooldownSeconds === 0;

  return (
    <article className="space-y-8 pt-10">
      <div>
        <Link to="/" className="text-sm font-medium text-ink-muted hover:text-ink">
          ← Back to drops
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
        <div className="md:col-span-7">
          <div className="aspect-[4/3] w-full overflow-hidden rounded-[20px] border border-border bg-surface-elevated">
            <img
              src={client.getPreviewUrl(item.previewUrl)}
              alt={`${item.title} watermarked preview`}
              className="h-full w-full object-cover"
            />
          </div>
          <p className="mt-3 text-xs text-ink-muted">
            Watermarked public preview. Source archive is delivered only to the single verified owner.
          </p>
        </div>

        <div className="flex flex-col gap-6 md:col-span-5">
          <div className="order-1">
            <span className="rounded-full border border-border bg-surface-elevated px-3 py-0.5 font-mono text-xs text-ink-muted">
              {item.category}
            </span>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight text-ink">{item.title}</h1>
          </div>

          <p className="order-3 text-base leading-relaxed text-ink-muted md:order-2">{item.description}</p>

          {item.tags.length > 0 && (
            <ul className="order-4 flex flex-wrap gap-1.5 md:order-3" aria-label="Component tags">
              {item.tags.map((tag) => (
                <li
                  key={tag}
                  className="rounded-full bg-surface-muted px-3 py-0.5 font-mono text-xs text-ink-muted"
                >
                  {tag}
                </li>
              ))}
            </ul>
          )}

          <div className="order-2 space-y-4 rounded-[20px] border border-border bg-surface-elevated p-6 md:order-4">
            <div className="text-sm font-medium text-ink">
              {item.status === 'ACQUIRED' && (
                <div className="space-y-1">
                  <p>
                    Acquired by <span className="font-serif text-[1.08em] italic">@{item.acquiredBy ?? 'owner'}</span>
                  </p>
                  <p className="text-xs text-ink-muted">
                    This component already has its single verified owner.
                  </p>
                </div>
              )}
              {item.status === 'AVAILABLE' && (
                <span className="inline-flex items-center gap-2 text-ink">
                  <span className="h-2 w-2 rounded-full bg-accent-detail" aria-hidden="true" />
                  Live now
                </span>
              )}
              {item.status === 'UPCOMING' && (
                <div className="space-y-1.5">
                  <div className="text-ink-muted">Dropping soon</div>
                  <Countdown
                    targetIso={item.dropAt}
                    onReachZero={handleReachZero}
                    className="font-mono text-2xl font-medium tabular-nums text-ink"
                  />
                  <p className="font-mono text-xs tabular-nums text-ink-muted">
                    Opens at {formatLocalDateTime(item.dropAt)}
                  </p>
                </div>
              )}
              {item.status === 'HELD' && <span className="text-ink-muted">Currently held by another member</span>}
            </div>

            {user && quota && (
              <div className="flex items-center gap-2.5 text-xs text-ink-muted">
                <QuotaDots used={quota.used} limit={quota.limit} />
                <span className="tabular-nums">
                  {quota.used} of {quota.limit} claims used this week
                </span>
              </div>
            )}

            {!user && item.status === 'AVAILABLE' ? (
              <div className="space-y-3">
                <Link
                  to={`/login?redirect=${encodeURIComponent(location.pathname)}`}
                  state={{ from: location }}
                  className="block w-full rounded-full bg-accent px-5 py-3 text-center text-sm font-semibold text-accent-ink transition hover:bg-accent-hover"
                >
                  Sign in to claim
                </Link>
                <p className="text-center text-xs text-ink-muted">
                  New here?{' '}
                  <Link
                    to={`/register?redirect=${encodeURIComponent(location.pathname)}`}
                    state={{ from: location }}
                    className="font-medium text-ink underline underline-offset-4"
                  >
                    Create an account
                  </Link>
                </p>
              </div>
            ) : user && item.status === 'AVAILABLE' ? (
              <button
                type="button"
                disabled={!canHold}
                onClick={() => void handleHold()}
                className="w-full rounded-full bg-accent px-5 py-3 text-sm font-semibold text-accent-ink transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                {holdPending
                  ? 'Placing hold…'
                  : cooldownSeconds > 0
                    ? `Retry in ${cooldownSeconds}s`
                    : 'Hold component'}
              </button>
            ) : (
              <button
                type="button"
                disabled
                className="w-full cursor-not-allowed rounded-full border border-border bg-surface-muted px-5 py-3 text-sm font-medium text-ink-muted opacity-75"
              >
                {item.status === 'UPCOMING'
                  ? 'Not yet live'
                  : item.status === 'ACQUIRED'
                    ? 'Already acquired'
                    : 'Unavailable'}
              </button>
            )}

            {(holdSuccess || holdError) && (
              <div
                ref={statusRef}
                tabIndex={-1}
                role="status"
                aria-live="polite"
                className="rounded-[12px] border border-border bg-surface px-4 py-3 text-xs outline-none"
              >
                {holdError ? (
                  <div className="space-y-1 text-danger">
                    <p className="font-semibold">{holdError.title}</p>
                    <p>{holdError.message}</p>
                    {holdError.actionTo && holdError.actionLabel && (
                      <Link to={holdError.actionTo} className="inline-block underline">
                        {holdError.actionLabel}
                      </Link>
                    )}
                  </div>
                ) : (
                  <p className="text-success">{holdSuccess}</p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
