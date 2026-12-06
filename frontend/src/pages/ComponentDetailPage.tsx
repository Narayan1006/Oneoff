import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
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

export function ComponentDetailPage({ client = apiClient }: ComponentDetailPageProps) {
  const { id = '' } = useParams<{ id: string }>();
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

  // If client countdown reached zero but server still says UPCOMING, retry with small backoff.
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
      setHoldSuccess('Hold placed for 10 minutes. Confirm or cancel in the banner above.');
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
      <div className="mx-auto max-w-4xl space-y-6 pt-8" aria-label="Loading component details">
        <div className="aspect-[4/3] w-full animate-pulse rounded-xl bg-surface-muted" />
        <div className="h-8 w-1/2 animate-pulse rounded bg-surface-muted" />
        <div className="h-20 w-full animate-pulse rounded bg-surface-muted" />
      </div>
    );
  }

  if (error || !item) {
    return (
      <div className="mx-auto max-w-2xl pt-12">
        <div role="alert" className="rounded-xl border border-danger/20 bg-danger-bg p-6 text-sm text-danger">
          <p className="font-medium">Could not load this component.</p>
          <div className="mt-4 flex gap-3">
            <button
              type="button"
              onClick={retry}
              className="rounded-lg bg-accent px-4 py-2 text-xs font-medium text-accent-ink hover:bg-accent-hover"
            >
              Retry
            </button>
            <Link to="/" className="rounded-lg border border-border bg-surface-elevated px-4 py-2 text-xs font-medium text-ink">
              Back to drops
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const canHold = Boolean(user) && item.status === 'AVAILABLE' && !holdPending && cooldownSeconds === 0;

  return (
    <article className="mx-auto max-w-4xl space-y-8 pt-8">
      <div>
        <Link to="/" className="text-sm font-medium text-ink-muted hover:text-ink">
          ← Back to drops
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-8 md:grid-cols-5">
        <div className="md:col-span-3">
          <div className="aspect-[4/3] w-full overflow-hidden rounded-xl border border-border bg-surface-muted">
            <img
              src={client.getPreviewUrl(item.previewUrl)}
              alt={`${item.title} watermarked preview`}
              className="h-full w-full object-cover"
            />
          </div>
          <p className="mt-2 text-xs text-ink-muted">
            Watermarked public preview. Source archive is delivered only to the single verified owner.
          </p>
        </div>

        <div className="space-y-5 md:col-span-2">
          <div>
            <span className="rounded bg-surface-muted px-2 py-0.5 font-mono text-xs text-ink-muted">
              {item.category}
            </span>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">{item.title}</h1>
            <p className="mt-3 text-sm leading-relaxed text-ink-muted">{item.description}</p>
          </div>

          {item.tags.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label="Component tags">
              {item.tags.map((tag) => (
                <li
                  key={tag}
                  className="rounded border border-border bg-surface-elevated px-2.5 py-0.5 font-mono text-xs text-ink-muted"
                >
                  #{tag}
                </li>
              ))}
            </ul>
          )}

          <div className="space-y-3 rounded-xl border border-border bg-surface-elevated p-4">
            <div className="text-sm font-medium text-ink">
              {item.status === 'ACQUIRED' && (
                <span>Acquired by @{item.acquiredBy ?? 'owner'}</span>
              )}
              {item.status === 'AVAILABLE' && <span className="text-success">Live now — Available</span>}
              {item.status === 'UPCOMING' && (
                <div className="space-y-1">
                  <div>Dropping soon</div>
                  <Countdown targetIso={item.dropAt} onReachZero={handleReachZero} />
                  <p className="text-xs text-ink-muted">
                    Local drop time: {formatLocalDateTime(item.dropAt)}
                  </p>
                </div>
              )}
              {item.status === 'HELD' && <span className="text-ink-muted">Currently held</span>}
            </div>

            {user && quota && (
              <p className="text-xs text-ink-muted">
                {quota.used} of {quota.limit} claims used this week
              </p>
            )}

            <button
              type="button"
              disabled={!canHold}
              onClick={() => void handleHold()}
              className="w-full rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-accent-ink transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {holdPending
                ? 'Placing hold…'
                : cooldownSeconds > 0
                  ? `Retry in ${cooldownSeconds}s`
                  : 'Hold component'}
            </button>

            {!user && (
              <p className="text-center text-xs text-ink-muted">
                <Link to="/login" className="font-medium text-ink underline underline-offset-4">
                  Log in to claim
                </Link>
              </p>
            )}

            {(holdSuccess || holdError) && (
              <div
                ref={statusRef}
                tabIndex={-1}
                role="status"
                aria-live="polite"
                className="rounded-lg border border-border bg-surface px-3 py-2 text-xs outline-none"
              >
                {holdError ? (
                  <div className="text-danger space-y-1">
                    <p className="font-medium">{holdError.title}</p>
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
