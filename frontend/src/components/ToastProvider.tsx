import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useInRouterContext, useLocation } from 'react-router-dom';
import { ToastContext, type ToastItem } from './toastContext';

const AUTO_DISMISS_MS = 5000;

function RouteToastClearer({ onRouteChange }: { onRouteChange: () => void }) {
  const location = useLocation();
  useEffect(() => {
    onRouteChange();
  }, [location.pathname, onRouteChange]);
  return null;
}

interface InternalToast extends ToastItem {
  remainingMs: number;
  startedAt: number | null;
  paused: boolean;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<InternalToast[]>([]);
  const timersRef = useRef<Map<number, number>>(new Map());
  const nextIdRef = useRef(1);
  const inRouter = useInRouterContext();

  const clearTimer = useCallback((id: number) => {
    const t = timersRef.current.get(id);
    if (t !== undefined) {
      window.clearTimeout(t);
      timersRef.current.delete(id);
    }
  }, []);

  const dismiss = useCallback(
    (id: number) => {
      clearTimer(id);
      setToasts((prev) => prev.filter((t) => t.id !== id));
    },
    [clearTimer],
  );

  const scheduleDismiss = useCallback(
    (id: number, delayMs: number) => {
      clearTimer(id);
      const timerId = window.setTimeout(() => {
        timersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, Math.max(0, delayMs));
      timersRef.current.set(id, timerId);
    },
    [clearTimer],
  );

  const clearAllToasts = useCallback(() => {
    timersRef.current.forEach((timerId) => window.clearTimeout(timerId));
    timersRef.current.clear();
    setToasts([]);
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timerId) => window.clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  const showToast = useCallback(
    (toast: Omit<ToastItem, 'id'>) => {
      const id = nextIdRef.current++;
      const now = Date.now();
      setToasts((prev) => {
        if (prev.some((t) => t.kind === toast.kind && t.message === toast.message)) {
          return prev;
        }
        const entry: InternalToast = {
          ...toast,
          id,
          remainingMs: AUTO_DISMISS_MS,
          startedAt: now,
          paused: false,
        };
        scheduleDismiss(id, AUTO_DISMISS_MS);
        return [...prev.slice(-2), entry];
      });
    },
    [scheduleDismiss],
  );

  const pauseToast = useCallback(
    (id: number) => {
      clearTimer(id);
      const now = Date.now();
      setToasts((prev) =>
        prev.map((t) => {
          if (t.id !== id || t.paused) return t;
          const elapsed = t.startedAt !== null ? now - t.startedAt : 0;
          return {
            ...t,
            paused: true,
            remainingMs: Math.max(250, t.remainingMs - elapsed),
            startedAt: null,
          };
        }),
      );
    },
    [clearTimer],
  );

  const resumeToast = useCallback(
    (id: number) => {
      const now = Date.now();
      setToasts((prev) =>
        prev.map((t) => {
          if (t.id !== id || !t.paused) return t;
          scheduleDismiss(id, t.remainingMs);
          return {
            ...t,
            paused: false,
            startedAt: now,
          };
        }),
      );
    },
    [scheduleDismiss],
  );

  const value = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={value}>
      {inRouter ? <RouteToastClearer onRouteChange={clearAllToasts} /> : null}
      {children}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="pointer-events-none fixed top-20 right-4 z-50 flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2 md:top-28 sm:right-6"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.kind === 'error' ? 'alert' : 'status'}
            onMouseEnter={() => pauseToast(t.id)}
            onMouseLeave={() => resumeToast(t.id)}
            onFocus={() => pauseToast(t.id)}
            onBlur={() => resumeToast(t.id)}
            className={`animate-fade-up pointer-events-auto flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm shadow-[var(--shadow-soft)] ${
              t.kind === 'error'
                ? 'border-danger/30 bg-danger-bg text-danger'
                : 'border-ink bg-surface-elevated text-ink'
            }`}
          >
            <p className="font-medium">{t.message}</p>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => dismiss(t.id)}
              className="shrink-0 rounded-md px-1.5 py-0.5 text-xs font-medium text-ink-muted hover:text-ink"
            >
              Dismiss
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
