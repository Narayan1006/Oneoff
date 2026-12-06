import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, apiClient, type ApiClient } from '../api/client';
import { mapApiError, type MappedErrorInfo } from '../api/errors';
import { IdempotencyAttemptManager } from '../api/idempotency';
import { useAuth } from '../auth/authContext';
import { Countdown } from './Countdown';

interface ActiveHoldBannerProps {
  client?: ApiClient;
}

export function ActiveHoldBanner({ client = apiClient }: ActiveHoldBannerProps) {
  const { user, quota, refreshQuota } = useAuth();
  const activeHold = user ? quota?.activeHold ?? null : null;

  const attemptManagerRef = useRef<IdempotencyAttemptManager>(new IdempotencyAttemptManager());
  const statusRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef<boolean>(true);

  const [pendingAction, setPendingAction] = useState<'confirm' | 'cancel' | null>(null);
  const [confirmingCancel, setConfirmingCancel] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorInfo, setErrorInfo] = useState<MappedErrorInfo | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const id = window.setTimeout(() => {
      if (mountedRef.current) setCooldownSeconds((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearTimeout(id);
  }, [cooldownSeconds]);

  useEffect(() => {
    if ((statusMessage || errorInfo) && statusRef.current) {
      statusRef.current.focus();
    }
  }, [statusMessage, errorInfo]);

  if (!activeHold && !statusMessage) {
    return null;
  }

  async function handleConfirm() {
    if (!activeHold || pendingAction) return;
    setPendingAction('confirm');
    setErrorInfo(null);
    setStatusMessage(null);

    const attemptId = `confirm-${activeHold.claimId}`;
    const key = attemptManagerRef.current.getKeyForAttempt(attemptId);

    try {
      const result = await client.confirmClaim(activeHold.claimId, key);
      if (!mountedRef.current) return;
      attemptManagerRef.current.clearAttempt(attemptId);
      await refreshQuota();
      if (!mountedRef.current) return;
      if (!result.idempotentReplay) {
        setStatusMessage('Claim confirmed! Component added to My Components.');
      }
    } catch (err) {
      if (!mountedRef.current) return;
      if (err instanceof ApiError) {
        // Definitive 4xx business error: clear attempt so next click starts a fresh attempt with a new key.
        // Exception: 503/408/network error keeps the SAME key for safe retry.
        if (err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) {
          attemptManagerRef.current.clearAttempt(attemptId);
        }
        if (err.code === 'HOLD_EXPIRED') {
          await refreshQuota();
        }
      }
      const mapped = mapApiError(err);
      setErrorInfo(mapped);
      if (mapped.retryAfterSeconds) {
        setCooldownSeconds(mapped.retryAfterSeconds);
      }
    } finally {
      if (mountedRef.current) setPendingAction(null);
    }
  }

  async function handleCancel() {
    if (!activeHold || pendingAction) return;
    setPendingAction('cancel');
    setErrorInfo(null);
    setStatusMessage(null);

    try {
      await client.cancelClaim(activeHold.claimId);
      if (!mountedRef.current) return;
      setConfirmingCancel(false);
      await refreshQuota();
      if (!mountedRef.current) return;
      setStatusMessage('Hold cancelled. Component is available again.');
    } catch (err) {
      if (!mountedRef.current) return;
      const mapped = mapApiError(err);
      setErrorInfo(mapped);
      if (mapped.retryAfterSeconds) {
        setCooldownSeconds(mapped.retryAfterSeconds);
      }
    } finally {
      if (mountedRef.current) setPendingAction(null);
    }
  }

  return (
    <aside
      aria-label="Active hold banner"
      className="border-b border-border bg-surface-muted px-4 py-3"
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {activeHold ? (
          <>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="font-semibold text-ink">Active hold</span>
              <Link
                to={`/components/${activeHold.componentId}`}
                className="font-medium text-ink underline underline-offset-4"
              >
                View component
              </Link>
              <Countdown
                targetIso={activeHold.expiresAt}
                labelPrefix="Expires in"
                onReachZero={() => void refreshQuota()}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={pendingAction !== null || cooldownSeconds > 0}
                onClick={() => void handleConfirm()}
                className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink hover:bg-accent-hover disabled:opacity-50"
              >
                {pendingAction === 'confirm'
                  ? 'Confirming…'
                  : cooldownSeconds > 0
                    ? `Retry in ${cooldownSeconds}s`
                    : 'Confirm'}
              </button>

              {!confirmingCancel ? (
                <button
                  type="button"
                  disabled={pendingAction !== null}
                  onClick={() => setConfirmingCancel(true)}
                  className="rounded-md border border-border bg-surface-elevated px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface disabled:opacity-50"
                >
                  Cancel hold
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={pendingAction !== null}
                    onClick={() => void handleCancel()}
                    className="rounded-md bg-danger px-2.5 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                  >
                    {pendingAction === 'cancel' ? 'Cancelling…' : 'Yes, cancel'}
                  </button>
                  <button
                    type="button"
                    disabled={pendingAction !== null}
                    onClick={() => setConfirmingCancel(false)}
                    className="rounded-md border border-border bg-surface-elevated px-2.5 py-1.5 text-xs font-medium text-ink"
                  >
                    Keep
                  </button>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex items-center justify-between w-full text-sm">
            <span>{statusMessage}</span>
            <Link to="/me/components" className="font-medium text-ink underline underline-offset-4">
              Go to My Components
            </Link>
          </div>
        )}
      </div>

      {(errorInfo || (activeHold && statusMessage)) && (
        <div
          ref={statusRef}
          tabIndex={-1}
          role="status"
          aria-live="polite"
          className="mx-auto mt-2 max-w-5xl rounded-md border border-border bg-surface-elevated px-3 py-2 text-xs text-ink outline-none"
        >
          {errorInfo ? (
            <span className="text-danger">
              {errorInfo.message}{' '}
              {errorInfo.actionTo && errorInfo.actionLabel && (
                <Link to={errorInfo.actionTo} className="underline">
                  {errorInfo.actionLabel}
                </Link>
              )}
            </span>
          ) : (
            <span>{statusMessage}</span>
          )}
        </div>
      )}
    </aside>
  );
}
