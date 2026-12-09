import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ApiError, apiClient, type ApiClient } from '../api/client';
import { mapApiError, type MappedErrorInfo } from '../api/errors';
import { IdempotencyAttemptManager } from '../api/idempotency';
import { useAuth } from '../auth/authContext';
import { Countdown } from '../components/Countdown';
import { useToast } from '../components/toastContext';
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
  const { showToast } = useToast();

  const { data: item, isLoading, error, retry } = useAbortableQuery(
    (signal) => client.getComponent(id, signal),
    [client, id],
  );

  const [countdownHitZero, setCountdownHitZero] = useState<boolean>(false);
  const [holdPending, setHoldPending] = useState<boolean>(false);
  const [holdError, setHoldError] = useState<MappedErrorInfo | null>(null);
  const [confirmingCancel, setConfirmingCancel] = useState<boolean>(false);
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(0);

  const attemptManagerRef = useRef<IdempotencyAttemptManager>(new IdempotencyAttemptManager());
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
    setHoldError(null);
    setConfirmingCancel(false);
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
    if (holdError && statusRef.current) {
      statusRef.current.focus();
    }
  }, [holdError]);

  const handleReachZero = useCallback(() => {
    setCountdownHitZero(true);
    retry();
  }, [retry]);

  async function handleHold() {
    if (!item || holdPending || cooldownSeconds > 0) return;
    setHoldPending(true);
    setHoldError(null);

    try {
      await client.placeHold(item.id);
      if (!mountedRef.current) return;
      await refreshQuota();
      retry();
      if (!mountedRef.current) return;
      showToast({ kind: 'success', message: 'Hold placed for 10 minutes.' });
    } catch (err) {
      if (!mountedRef.current) return;
      const mapped = mapApiError(err);
      setHoldError(mapped);
      showToast({ kind: 'error', message: mapped.message });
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

  async function handleConfirmActiveHold() {
    const activeHold = quota?.activeHold;
    if (!activeHold || holdPending || cooldownSeconds > 0) return;
    setHoldPending(true);
    setHoldError(null);
    const attemptId = `detail-confirm-${activeHold.id}`;
    const key = attemptManagerRef.current.getKeyForAttempt(attemptId);
    try {
      const res = await client.confirmClaim(activeHold.id, key);
      if (!mountedRef.current) return;
      attemptManagerRef.current.clearAttempt(attemptId);
      await refreshQuota();
      retry();
      if (!res.idempotentReplay) {
        showToast({ kind: 'success', message: 'Claim confirmed! Added to My Components.' });
      }
    } catch (err) {
      if (!mountedRef.current) return;
      if (err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) {
        attemptManagerRef.current.clearAttempt(attemptId);
      }
      const mapped = mapApiError(err);
      setHoldError(mapped);
      showToast({ kind: 'error', message: mapped.message });
    } finally {
      if (mountedRef.current) setHoldPending(false);
    }
  }

  async function handleCancelActiveHold() {
    const activeHold = quota?.activeHold;
    if (!activeHold || holdPending) return;
    setHoldPending(true);
    setHoldError(null);
    try {
      await client.cancelClaim(activeHold.id);
      if (!mountedRef.current) return;
      setConfirmingCancel(false);
      await refreshQuota();
      retry();
      showToast({ kind: 'success', message: 'Hold cancelled.' });
    } catch (err) {
      if (!mountedRef.current) return;
      const mapped = mapApiError(err);
      setHoldError(mapped);
      showToast({ kind: 'error', message: mapped.message });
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
    <article className="space-y-8 pt-8 sm:pt-12">
      <div className="flex items-center justify-between border-b border-ink pb-4">
        <Link to="/" className="text-sm font-semibold text-ink hover:text-accent-detail">
          ← Back to drops
        </Link>
        <span className="font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">
          {item.category}
        </span>
      </div>

      <header className="grid gap-8 py-2 md:grid-cols-[1.5fr_0.5fr] md:items-end">
        <div>
          <p className="mb-4 font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">
            {item.category} component / React + Tailwind
          </p>
          <h1 className="max-w-4xl text-4xl font-semibold leading-[0.95] tracking-[-0.02em] text-ink sm:text-6xl">
            {item.title}
          </h1>
        </div>
        <div className="border-l border-ink pl-5">
          {item.status === 'UPCOMING' ? (
            <p className="text-sm leading-6 text-ink-muted">
              The preview appears when the drop goes live.
            </p>
          ) : (
            <>
              {item.description && <p className="text-sm leading-6 text-ink-muted">{item.description}</p>}
              {item.tags && item.tags.length > 0 && (
                <ul className="mt-4 flex flex-wrap gap-2" aria-label="Component tags">
                  {item.tags.map((tag) => (
                    <li
                      key={tag}
                      className="rounded-full border border-border bg-surface-elevated px-2.5 py-1 font-mono text-xs uppercase tracking-[0.08em] text-ink-muted"
                    >
                      {tag}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </header>

      <div className="grid items-start gap-8 lg:grid-cols-12">
        <div className="relative lg:col-span-8">
          <span className="absolute -left-3 -top-3 hidden h-20 w-20 bg-accent lg:block" aria-hidden="true" />
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[20px] border border-border bg-surface-elevated">
            {item.status === 'UPCOMING' ? (
              <div className="flex h-full w-full flex-col items-center justify-center gap-4 bg-accent-tint px-6 text-center">
                <span className="font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">
                  Dropping soon
                </span>
                <Countdown
                  targetIso={item.dropAt}
                  onReachZero={handleReachZero}
                  className="font-mono text-4xl font-semibold tabular-nums text-ink sm:text-5xl"
                />
                <p className="max-w-sm text-sm text-ink-muted">
                  The preview appears when the drop goes live.
                </p>
              </div>
            ) : (
              <img
                src={item.previewUrl ? client.getPreviewUrl(item.previewUrl) : ''}
                alt={`${item.title} watermarked preview`}
                className="h-full w-full object-cover"
              />
            )}
          </div>
          <div className="mt-0 grid border-x border-b border-ink bg-surface-elevated sm:grid-cols-3">
            <div className="border-b border-border p-4 sm:border-b-0 sm:border-r">
              <span className="font-mono text-xs uppercase tracking-[0.12em] text-ink-muted">Category</span>
              <p className="mt-1 text-sm font-semibold text-ink">{item.category}</p>
            </div>
            <div className="border-b border-border p-4 sm:border-b-0 sm:border-r">
              <span className="font-mono text-xs uppercase tracking-[0.12em] text-ink-muted">Preview</span>
              <p className="mt-1 text-sm font-semibold text-ink">Watermarked 4:3</p>
            </div>
            <div className="p-4">
              <span className="font-mono text-xs uppercase tracking-[0.12em] text-ink-muted">License</span>
              <p className="mt-1 text-sm font-semibold text-ink">Single owner</p>
            </div>
          </div>
          <p className="mt-3 text-xs text-ink-muted">
            Watermarked public preview. Source archive is delivered only to the single verified owner.
          </p>
        </div>

        <aside className="order-first lg:order-none lg:col-span-4">
          <div className="mb-4 flex items-center justify-between border-b border-ink pb-3">
            <span className="font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">Current state</span>
          </div>
          <div className="space-y-4 rounded-[20px] border border-border bg-surface-elevated p-6">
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
              {item.status === 'HELD' && (
                <div className="space-y-2">
                  <span className="flex items-center gap-2 font-medium text-ink">
                    <span className="h-2 w-2 rounded-full bg-warning" aria-hidden="true" />
                    {quota?.activeHold?.componentId === item.id
                      ? 'Held by you'
                      : 'Currently held by another member'}
                  </span>
                  {quota?.activeHold?.componentId === item.id && (
                    <Countdown
                      targetIso={quota.activeHold.expiresAt}
                      labelPrefix="Expires in"
                      onReachZero={() => {
                        void refreshQuota();
                        retry();
                      }}
                      className="block font-mono text-2xl font-medium tabular-nums text-ink"
                    />
                  )}
                </div>
              )}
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
            ) : user && item.status === 'HELD' && quota?.activeHold?.componentId === item.id ? (
              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={holdPending || cooldownSeconds > 0}
                  onClick={() => void handleConfirmActiveHold()}
                  className="w-full rounded-full bg-accent px-5 py-3 text-sm font-semibold text-accent-ink transition hover:bg-accent-hover disabled:opacity-50"
                >
                  {holdPending ? 'Working…' : 'Confirm'}
                </button>
                {!confirmingCancel ? (
                  <button
                    type="button"
                    disabled={holdPending}
                    onClick={() => setConfirmingCancel(true)}
                    className="w-full rounded-full border border-control-border bg-surface px-5 py-2.5 text-xs font-medium text-ink hover:bg-accent-tint"
                  >
                    Cancel hold
                  </button>
                ) : (
                  <div className="flex items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={holdPending}
                      onClick={() => void handleCancelActiveHold()}
                      className="rounded-full bg-danger px-4 py-1.5 text-xs font-semibold text-white"
                    >
                      Yes, cancel
                    </button>
                    <button
                      type="button"
                      disabled={holdPending}
                      onClick={() => setConfirmingCancel(false)}
                      className="px-3 py-1.5 text-xs font-medium text-ink-muted"
                    >
                      Keep
                    </button>
                  </div>
                )}
              </div>
            ) : item.status === 'UPCOMING' ? null : (
              <button
                type="button"
                disabled
                className="w-full cursor-not-allowed rounded-full border border-border bg-surface-muted px-5 py-3 text-sm font-medium text-ink-muted opacity-75"
              >
                {item.status === 'ACQUIRED' ? 'Already acquired' : 'Unavailable'}
              </button>
            )}

            {holdError && (
              <div
                ref={statusRef}
                tabIndex={-1}
                role="status"
                aria-live="polite"
                className="rounded-[12px] border border-danger/30 bg-danger-bg px-4 py-3 text-xs text-danger outline-none"
              >
                <div className="space-y-1">
                  <p className="font-semibold">{holdError.title}</p>
                  <p>{holdError.message}</p>
                  {holdError.actionTo && holdError.actionLabel && (
                    <Link to={holdError.actionTo} className="inline-block underline">
                      {holdError.actionLabel}
                    </Link>
                  )}
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </article>
  );
}
