import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, apiClient, type ApiClient } from '../api/client';
import { useComponentTitles } from '../api/componentTitleCache';
import { mapApiError, type MappedErrorInfo } from '../api/errors';
import { IdempotencyAttemptManager } from '../api/idempotency';
import { getServerNowMs } from '../api/serverTime';
import { useAuth } from '../auth/authContext';
import { Countdown } from './Countdown';

interface ActiveHoldBannerProps {
  client?: ApiClient;
}

export function ActiveHoldBanner({ client = apiClient }: ActiveHoldBannerProps) {
  const { user, quota, refreshQuota } = useAuth();
  const activeHold = user ? quota?.activeHold ?? null : null;
  const titles = useComponentTitles(activeHold ? [activeHold.componentId] : [], client);

  const attemptManagerRef = useRef<IdempotencyAttemptManager>(new IdempotencyAttemptManager());
  const statusRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef<boolean>(true);

  const [pendingAction, setPendingAction] = useState<'confirm' | 'cancel' | null>(null);
  const [confirmingCancel, setConfirmingCancel] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorInfo, setErrorInfo] = useState<MappedErrorInfo | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(() => getServerNowMs());

  useEffect(() => {
    if (!activeHold) return;
    setNowMs(getServerNowMs());
    const id = window.setInterval(() => {
      if (mountedRef.current) setNowMs(getServerNowMs());
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeHold]);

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

    const attemptId = `confirm-${activeHold.id}`;
    const key = attemptManagerRef.current.getKeyForAttempt(attemptId);

    try {
      const result = await client.confirmClaim(activeHold.id, key);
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
      await client.cancelClaim(activeHold.id);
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

  const expiresMs = activeHold ? Date.parse(activeHold.expiresAt) : Number.NaN;
  const remainingSec = Number.isFinite(expiresMs) ? Math.max(0, Math.floor((expiresMs - nowMs) / 1000)) : 0;
  const isExpired = Boolean(activeHold) && remainingSec <= 0;
  const isExpiring = Boolean(activeHold) && remainingSec > 0 && remainingSec < 60;
  const holdTitle = activeHold ? (titles[activeHold.componentId] ?? 'Active hold') : '';

  const barToneClass = isExpired
    ? 'border-danger bg-danger-bg'
    : isExpiring
      ? 'border-warning bg-warning-bg'
      : 'border-ink bg-surface-elevated';

  return (
    <aside
      aria-label="Active hold banner"
      data-hold-state={isExpired ? 'expired' : isExpiring ? 'expiring' : 'active'}
      className={`fixed bottom-3 left-1/2 z-40 w-[calc(100%-1.5rem)] max-w-[740px] -translate-x-1/2 rounded-2xl border px-4 py-3 shadow-[var(--shadow-soft)] sm:bottom-4 sm:rounded-full sm:px-5 ${barToneClass}`}
    >
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        {activeHold ? (
          <>
            <div className="flex items-center justify-between gap-3 sm:justify-start">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      isExpired ? 'bg-danger' : isExpiring ? 'bg-warning' : 'bg-accent-detail'
                    }`}
                    aria-hidden="true"
                  />
                  <Link
                    to={`/components/${activeHold.componentId}`}
                    className="truncate text-sm font-semibold text-ink hover:underline"
                  >
                    {holdTitle}
                  </Link>
                  <span className="sr-only">Active hold View</span>
                </div>
                <p className="pl-4 text-xs text-ink-muted">
                  {isExpired ? 'Hold expired' : isExpiring ? 'Held for you · Expiring soon' : 'Held for you'}
                </p>
              </div>
              <Countdown
                targetIso={activeHold.expiresAt}
                labelPrefix="Expires in"
                onReachZero={() => void refreshQuota()}
                className={`shrink-0 font-mono text-sm font-semibold tabular-nums sm:text-base ${
                  isExpired ? 'text-danger' : isExpiring ? 'text-warning' : 'text-ink'
                }`}
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={pendingAction !== null || cooldownSeconds > 0 || isExpired}
                onClick={() => void handleConfirm()}
                className="rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover disabled:opacity-50"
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
                  className="px-2 py-1 text-xs font-medium text-ink-muted hover:text-ink disabled:opacity-50"
                >
                  Cancel hold
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={pendingAction !== null}
                    onClick={() => void handleCancel()}
                    className="rounded-full bg-danger px-3 py-1 text-xs font-medium text-white disabled:opacity-50"
                  >
                    {pendingAction === 'cancel' ? 'Cancelling…' : 'Yes, cancel'}
                  </button>
                  <button
                    type="button"
                    disabled={pendingAction !== null}
                    onClick={() => setConfirmingCancel(false)}
                    className="px-2 py-1 text-xs font-medium text-ink-muted hover:text-ink"
                  >
                    Keep
                  </button>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex w-full items-center justify-between gap-3 text-xs sm:text-sm">
            <span className="text-ink">{statusMessage}</span>
            <Link to="/me/components" className="shrink-0 font-medium text-ink underline underline-offset-4">
              My Components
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
          className="mt-2 rounded-[12px] border border-border bg-surface px-3 py-1.5 text-xs text-ink outline-none"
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
