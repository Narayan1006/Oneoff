import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, apiClient, type ApiClient } from '../api/client';
import { mapApiError, type MappedErrorInfo } from '../api/errors';
import { IdempotencyAttemptManager } from '../api/idempotency';
import type { ClaimState } from '../api/types';
import { useAuth } from '../auth/authContext';
import { Countdown } from '../components/Countdown';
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
      return 'bg-success-bg text-success';
    case 'HELD':
      return 'bg-surface-muted text-ink';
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

  const attemptManagerRef = useRef<IdempotencyAttemptManager>(new IdempotencyAttemptManager());
  const statusRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef<boolean>(true);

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
        setStatusMessage('Claim confirmed! Visit My Components to download.');
      }
    } catch (err) {
      if (!mountedRef.current) return;
      if (err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) {
        attemptManagerRef.current.clearAttempt(attemptId);
      }
      const mapped = mapApiError(err);
      setActionError(mapped);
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
    <div className="mx-auto max-w-4xl space-y-6 pt-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">My Claims</h1>
          <p className="mt-1 text-sm text-ink-muted">Track active holds and your 7-day claim history.</p>
        </div>

        {quota && (
          <section
            aria-label="Weekly quota meter"
            className="rounded-xl border border-border bg-surface-elevated px-4 py-3 text-sm"
          >
            <p className="font-medium text-ink">
              {quota.used} of {quota.limit} claims used this week
            </p>
            {nextSlotText && (
              <p className="mt-0.5 text-xs text-ink-muted">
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
          className="rounded-xl border border-border bg-surface-elevated p-4 text-sm outline-none"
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
        <div role="alert" className="rounded-xl border border-danger/20 bg-danger-bg p-4 text-sm text-danger">
          <p>Unable to load claims.</p>
          <button
            type="button"
            onClick={retry}
            className="mt-2 rounded bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink"
          >
            Retry
          </button>
        </div>
      )}

      {!isLoading && !error && claims && claims.length === 0 && (
        <div className="rounded-xl border border-border bg-surface-elevated p-8 text-center text-sm text-ink-muted">
          You have not placed any claims yet.{' '}
          <Link to="/" className="font-medium text-ink underline">
            Browse drops
          </Link>
        </div>
      )}

      {!isLoading && !error && claims && claims.length > 0 && (
        <ul className="space-y-3">
          {claims.map((claim) => (
            <li
              key={claim.id}
              className="flex flex-col gap-3 rounded-xl border border-border bg-surface-elevated p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${stateBadgeClass(claim.state)}`}>
                    {claim.state}
                  </span>
                  <Link
                    to={`/components/${claim.componentId}`}
                    className="font-mono text-xs text-ink underline underline-offset-4"
                  >
                    Component {claim.componentId.slice(0, 8)}
                  </Link>
                </div>
                <p className="text-xs text-ink-muted">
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
                    className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink hover:bg-accent-hover disabled:opacity-50"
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
                      className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-ink"
                    >
                      Cancel
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={pendingId !== null}
                        onClick={() => void handleCancel(claim.id)}
                        className="rounded-md bg-danger px-2.5 py-1.5 text-xs font-medium text-white"
                      >
                        Yes, cancel
                      </button>
                      <button
                        type="button"
                        disabled={pendingId !== null}
                        onClick={() => setConfirmCancelId(null)}
                        className="rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-ink"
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
