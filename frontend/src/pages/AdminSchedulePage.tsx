import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, apiClient, type ApiClient } from '../api/client';
import { mapApiError } from '../api/errors';
import { formatIstAndLocal, istInputToUtcIso, utcIsoToIstInput } from '../api/serverTime';
import { NotAllowedView } from '../components/AdminRoute';
import { AdminTabs } from '../components/AdminTabs';
import type { ComponentSummary } from '../api/types';
import { useAbortableQuery } from '../hooks/useAbortableQuery';

function buildNext14DaysCalendar(schedule: ComponentSummary[]): Array<{
  dateKey: string;
  label: string;
  items: ComponentSummary[];
}> {
  const byIstDate = new Map<string, ComponentSummary[]>();
  for (const item of schedule) {
    if (!item.dropAt) continue;
    const istKey = utcIsoToIstInput(item.dropAt).slice(0, 10);
    if (!istKey) continue;
    const existing = byIstDate.get(istKey) ?? [];
    existing.push(item);
    byIstDate.set(istKey, existing);
  }

  const days: Array<{ dateKey: string; label: string; items: ComponentSummary[] }> = [];
  const baseMs = Date.now();
  const istFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const labelFmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  for (let i = 0; i < 14; i++) {
    const d = new Date(baseMs + i * 86_400_000);
    const dateKey = istFmt.format(d);
    days.push({
      dateKey,
      label: labelFmt.format(d),
      items: byIstDate.get(dateKey) ?? [],
    });
  }
  return days;
}

interface AdminSchedulePageProps {
  client?: ApiClient;
}

export function AdminSchedulePage({ client = apiClient }: AdminSchedulePageProps) {
  const { data: schedule, isLoading, error, retry } = useAbortableQuery(
    (signal) => client.getAdminSchedule(signal),
    [client],
  );

  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [confirmAutoAssign, setConfirmAutoAssign] = useState(false);
  const [autoAssigning, setAutoAssigning] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const statusRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if ((statusMessage || errorMessage) && statusRef.current) {
      statusRef.current.focus();
    }
  }, [statusMessage, errorMessage]);

  if (error instanceof ApiError && error.status === 403) {
    return <NotAllowedView />;
  }

  const unscheduledCount = (schedule ?? []).filter((c) => !c.dropAt).length;

  async function handleSaveSchedule(id: string, fallbackIst: string) {
    const rawIst = inputs[id] ?? fallbackIst;
    const utcIso = istInputToUtcIso(rawIst);
    if (!utcIso) {
      setErrorMessage('Please enter a valid IST (Asia/Kolkata) date and time.');
      return;
    }
    setSavingId(id);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await client.scheduleComponent(id, utcIso);
      if (!mountedRef.current) return;
      setStatusMessage('Schedule updated.');
      retry();
    } catch (err) {
      if (!mountedRef.current) return;
      setErrorMessage(mapApiError(err).message);
    } finally {
      if (mountedRef.current) setSavingId(null);
    }
  }

  async function handleAutoAssign() {
    if (autoAssigning) return;
    setAutoAssigning(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const assigned = await client.autoAssignSchedule();
      if (!mountedRef.current) return;
      setConfirmAutoAssign(false);
      setStatusMessage(`Auto-assigned ${assigned.length} upcoming component(s).`);
      retry();
    } catch (err) {
      if (!mountedRef.current) return;
      setErrorMessage(mapApiError(err).message);
    } finally {
      if (mountedRef.current) setAutoAssigning(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 pt-10">
      <div className="flex flex-col gap-4 border-b border-ink pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">
            Curator tools
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Drop Schedule</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Inputs use IST (Asia/Kolkata, UTC+05:30) and are converted to UTC for the API.
          </p>
        </div>
        <Link to="/admin" className="text-sm font-medium text-ink-muted hover:text-ink">
          ← Admin console
        </Link>
      </div>

      <AdminTabs />

      <section className="rounded-xl border border-ink bg-accent-tint p-4">
        {!confirmAutoAssign ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-ink">
              Unscheduled upcoming components: <span className="font-mono font-semibold">{unscheduledCount}</span>
            </p>
            <button
              type="button"
              onClick={() => setConfirmAutoAssign(true)}
              className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink hover:bg-accent-hover"
            >
              Auto-assign unscheduled
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-ink">
              Assign {unscheduledCount} unscheduled upcoming component(s) to the next available 20:00 IST daily slots?
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={autoAssigning}
                onClick={() => void handleAutoAssign()}
                className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink hover:bg-accent-hover disabled:opacity-50"
              >
                {autoAssigning ? 'Assigning…' : 'Confirm auto-assign'}
              </button>
              <button
                type="button"
                disabled={autoAssigning}
                onClick={() => setConfirmAutoAssign(false)}
                className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-ink"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>

      {(statusMessage || errorMessage) && (
        <div
          ref={statusRef}
          tabIndex={-1}
          role="status"
          aria-live="polite"
          className="rounded-xl border border-border bg-surface-elevated p-4 text-sm outline-none"
        >
          {errorMessage ? (
            <p className="text-danger">{errorMessage}</p>
          ) : (
            <p className="text-success">{statusMessage}</p>
          )}
        </div>
      )}

      {isLoading && <p className="text-sm text-ink-muted">Loading schedule…</p>}

      {!isLoading && Boolean(error) && (
        <div role="alert" className="rounded-xl border border-danger/20 bg-danger-bg p-4 text-sm text-danger">
          <p>Unable to load schedule.</p>
          <button
            type="button"
            onClick={retry}
            className="mt-2 rounded bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink"
          >
            Retry
          </button>
        </div>
      )}

      {!isLoading && !error && schedule && (
        <>
          <section aria-label="Next 14 days drop calendar" className="space-y-3">
            <div className="flex items-baseline justify-between">
              <h2 className="text-base font-semibold text-ink">Next 14 days (IST)</h2>
              <span className="font-mono text-xs text-ink-muted">Highlighted days have no drop scheduled</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
              {buildNext14DaysCalendar(schedule).map((day) => {
                const isEmpty = day.items.length === 0;
                return (
                  <div
                    key={day.dateKey}
                    data-empty-day={isEmpty ? 'true' : 'false'}
                    className={`rounded-xl border p-3 text-xs ${
                      isEmpty
                        ? 'border-warning/60 bg-warning-bg text-ink'
                        : 'border-ink bg-surface-elevated text-ink'
                    }`}
                  >
                    <p className="font-mono font-semibold">{day.label}</p>
                    <p className={`mt-1 ${isEmpty ? 'font-medium text-warning' : 'text-ink-muted'}`}>
                      {isEmpty ? 'No drops scheduled' : `${day.items.length} scheduled`}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          <ul className="space-y-3">
          {schedule.map((item) => {
            const times = formatIstAndLocal(item.dropAt);
            const currentVal = inputs[item.id] ?? utcIsoToIstInput(item.dropAt);
            return (
              <li
                key={item.id}
                className="flex flex-col gap-3 rounded-xl border border-border bg-surface-elevated p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <p className="font-semibold text-ink">{item.title}</p>
                  <p className="text-xs text-ink-muted">
                    Current: {times.ist} ({times.local} local)
                  </p>
                </div>

                {item.status === 'UPCOMING' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <label htmlFor={`sched-${item.id}`} className="sr-only">
                      Drop time IST for {item.title}
                    </label>
                    <input
                      id={`sched-${item.id}`}
                      type="datetime-local"
                      value={currentVal}
                      onChange={(e) => setInputs((prev) => ({ ...prev, [item.id]: e.target.value }))}
                      className="rounded-md border border-control-border bg-surface px-2.5 py-1.5 text-xs text-ink"
                    />
                    <button
                      type="button"
                      disabled={savingId !== null}
                      onClick={() => void handleSaveSchedule(item.id, currentVal)}
                      className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink hover:bg-accent-hover disabled:opacity-50"
                    >
                      {savingId === item.id ? 'Saving…' : 'Save'}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        </>
      )}
    </div>
  );
}
