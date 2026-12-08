import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, apiClient, type ApiClient } from '../api/client';
import { useComponentTitles } from '../api/componentTitleCache';
import { mapApiError, type MappedErrorInfo } from '../api/errors';
import { IdempotencyAttemptManager } from '../api/idempotency';
import type { ClaimState } from '../api/types';
import { useAuth } from '../auth/authContext';
import { Countdown } from '../components/Countdown';
import { OutageRetryState } from '../components/OutageRetryState';
import { useToast } from '../components/toastContext';
import { useAbortableQuery } from '../hooks/useAbortableQuery';

interface MyClaimsPageProps {
  client?: ApiClient;
}

function formatLocalDateTime(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function stateBadgeClass(state: ClaimState): string {
  switch (state) {
    case 'CONFIRMED':
      return 'border border-border bg-accent-tint text-ink';
    case 'HELD':
      return 'border border-border bg-surface-muted text-ink';
    default:
      return 'border border-border text-ink-muted';
  }
}

export function MyClaimsPage({ client = apiClient }: MyClaimsPageProps) {
  const { quota, refreshQuota } = useAuth();
  const { data: claims, isLoading, error, retry } = useAbortableQuery(
    (signal) => client.listMyClaims(signal),
    [client],
  );
  const claimTitles = useComponentTitles((claims ?? []).map((c) => c.componentId), client);

  const attemptManagerRef = useRef<IdempotencyAttemptManager>(new IdempotencyAttemptManager());
  const statusRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef<boolean>(true);
  const { showToast } = useToast();

  const [pendingId, setPendingId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<MappedErrorInfo | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const t = window.setTimeout(() => {
      if (mountedRef.current) setCooldownSeconds((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearTimeout(t);
  }, [cooldownSeconds]);

  useEffect(() => {
    if ((statusMessage || actionError) && statusRef.current) {
      statusRef.current.focus();
    }
  }, [statusMessage, actionError]);

  async function handleConfirm(claimId: string) {
    if (pendingId || cooldownSeconds > 0) return;
    setPendingId(claimId);
    setActionError(null);
    setStatusMessage(null);

    const attemptId = `confirm-${claimId}`;
    const key = attemptManagerRef.current.getKeyForAttempt(attemptId);

    try {
      const result = await client.confirmClaim(claimId, key);
      if (!mountedRef.current) return;
      attemptManagerRef.current.clearAttempt(attemptId);
      await refreshQuota();
      retry();
      if (!mountedRef.current) return;
      if (!result.idempotentReplay) {
        const msg = 'Claim confirmed! Visit My Components to download.';
        setStatusMessage(msg);
        showToast({ kind: 'success', message: msg });
      }
    } catch (err) {
      if (!mountedRef.current) return;
      if (err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) {
        attemptManagerRef.current.clearAttempt(attemptId);
      }
      const mapped = mapApiError(err);
      setActionError(mapped);
      showToast({ kind: 'error', message: mapped.message });
      if (mapped.retryAfterSeconds) {
        setCooldownSeconds(mapped.retryAfterSeconds);
      }
      await refreshQuota();
      retry();
    } finally {
      if (mountedRef.current) setPendingId(null);
    }
  }

  async function handleCancel(claimId: string) {
    if (pendingId) return;
    setPendingId(claimId);
    setActionError(null);
    setStatusMessage(null);

    try {
      await client.cancelClaim(claimId);
      if (!mountedRef.current) return;
      setConfirmCancelId(null);
      await refreshQuota();
      retry();
      if (!mountedRef.current) return;
      setStatusMessage('Hold cancelled.');
    } catch (err) {
      if (!mountedRef.current) return;
      setActionError(mapApiError(err));
    } finally {
      if (mountedRef.current) setPendingId(null);
    }
  }

  const nextSlotText = quota?.nextSlotOpensAt ? formatLocalDateTime(quota.nextSlotOpensAt) : null;

  return (
    <div className="space-y-8 pt-10">
      <div className="border-b border-ink pb-6 flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">
            Personal archive
          </p>
          <h1 className="mt-1.5 text-3xl font-semibold tracking-tight text-ink">My Claims</h1>
          <p className="mt-1.5 text-sm text-ink-muted">Track active holds and your 7-day claim history.</p>
        </div>

        {quota && (
          <section
            aria-label="Weekly quota meter"
            className="rounded-xl border border-ink bg-accent-tint px-5 py-3.5 text-sm"
          >
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5" aria-hidden="true">
                {Array.from({ length: quota.limit }).map((_, idx) => (
                  <span
                    key={idx}
                    className={`h-2.5 w-2.5 rounded-full border ${
                      idx < quota.used ? 'border-accent-detail bg-accent' : 'border-ink bg-surface-elevated'
                    }`}
                  />
                ))}
              </span>
              <p className="font-medium tabular-nums text-ink">
                {quota.used} of {quota.limit} claims used this week
              </p>
            </div>
            {nextSlotText && (
              <p className="mt-1 font-mono text-xs tabular-nums text-ink-muted">
                Next slot opens on {nextSlotText}
              </p>
            )}
          </section>
        )}
      </div>

      {(statusMessage || actionError) && (
        <div
          ref={statusRef}
          tabIndex={-1}
          role="status"
          aria-live="polite"
          className="rounded-[12px] border border-border bg-surface-elevated p-4 text-sm outline-none"
        >
          {actionError ? (
            <p className="text-danger">{actionError.message}</p>
          ) : (
            <p className="text-success">{statusMessage}</p>
          )}
        </div>
      )}

      {isLoading && <p className="text-sm text-ink-muted">Loading claims…</p>}

      {!isLoading && Boolean(error) && (
        <OutageRetryState message="Unable to load claims." onRetry={retry} />
      )}

      {!isLoading && !error && claims && claims.length === 0 && (
        <div className="rounded-xl border border-ink bg-surface-elevated p-10 text-center text-sm text-ink-muted">
          You have not placed any claims yet.{' '}
          <Link to="/" className="font-medium text-accent-detail underline underline-offset-4">
            Browse drops
          </Link>
        </div>
      )}

      {!isLoading && !error && claims && claims.length > 0 && (
        <ul className="divide-y divide-border rounded-xl border border-ink bg-surface-elevated">
          {claims.map((claim) => (
            <li
              key={claim.id}
              className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className={`rounded-full px-3 py-0.5 text-xs font-medium ${stateBadgeClass(claim.state)}`}>
                    {claim.state}
                  </span>
                  <Link
                    to={`/components/${claim.componentId}`}
                    className="text-sm font-semibold text-ink underline decoration-border underline-offset-4 hover:decoration-ink"
                  >
                    {claimTitles[claim.componentId] ?? `Component ${claim.componentId.slice(0, 8)}`}
                  </Link>
                </div>
                <p className="font-mono text-xs tabular-nums text-ink-muted">
                  Created {formatLocalDateTime(claim.createdAt)}
                </p>
                {claim.state === 'HELD' && (
                  <Countdown
                    targetIso={claim.expiresAt}
                    labelPrefix="Expires in"
                    onReachZero={() => {
                      void refreshQuota();
                      retry();
                    }}
                  />
                )}
              </div>

              {claim.state === 'HELD' && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={pendingId !== null || cooldownSeconds > 0}
                    onClick={() => void handleConfirm(claim.id)}
                    className="rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50"
                  >
                    {pendingId === claim.id
                      ? 'Confirming…'
                      : cooldownSeconds > 0
                        ? `Retry in ${cooldownSeconds}s`
                        : 'Confirm'}
                  </button>

                  {confirmCancelId !== claim.id ? (
                    <button
                      type="button"
                      disabled={pendingId !== null}
                      onClick={() => setConfirmCancelId(claim.id)}
                      className="rounded-full border border-control-border bg-surface-elevated px-3.5 py-1.5 text-xs font-medium text-ink hover:bg-accent-tint"
                    >
                      Cancel
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={pendingId !== null}
                        onClick={() => void handleCancel(claim.id)}
                        className="rounded-full bg-danger px-3 py-1.5 text-xs font-medium text-white"
                      >
                        Yes, cancel
                      </button>
                      <button
                        type="button"
                        disabled={pendingId !== null}
                        onClick={() => setConfirmCancelId(null)}
                        className="px-2 py-1 text-xs font-medium text-ink-muted"
                      >
                        Keep
                      </button>
                    </div>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
