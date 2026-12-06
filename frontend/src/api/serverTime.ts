let currentServerOffsetMs = 0;

export function syncServerOffsetFromDateHeader(
  dateHeader: string | null,
  clientNowMs: number = Date.now(),
): number {
  if (!dateHeader) {
    return currentServerOffsetMs;
  }
  const parsed = Date.parse(dateHeader);
  if (Number.isNaN(parsed)) {
    return currentServerOffsetMs;
  }
  currentServerOffsetMs = parsed - clientNowMs;
  return currentServerOffsetMs;
}

export function getCurrentServerOffsetMs(): number {
  return currentServerOffsetMs;
}

export function resetServerOffsetForTests(): void {
  currentServerOffsetMs = 0;
}

export function getServerNowMs(
  offsetMs: number = currentServerOffsetMs,
  clientNowMs: number = Date.now(),
): number {
  return clientNowMs + offsetMs;
}

export interface CountdownParts {
  remainingMs: number;
  label: string;
  isExpired: boolean;
}

export function formatCountdown(
  targetIso: string | null | undefined,
  serverNowMs: number,
): CountdownParts {
  if (!targetIso) {
    return { remainingMs: 0, label: '00:00:00', isExpired: true };
  }
  const targetMs = Date.parse(targetIso);
  if (Number.isNaN(targetMs)) {
    return { remainingMs: 0, label: '00:00:00', isExpired: true };
  }
  const remainingMs = Math.max(0, targetMs - serverNowMs);
  if (remainingMs <= 0) {
    return { remainingMs: 0, label: '00:00:00', isExpired: true };
  }

  const totalSeconds = Math.ceil(remainingMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  const label = days > 0 ? `${days}d ${hh}:${mm}:${ss}` : `${hh}:${mm}:${ss}`;

  return { remainingMs, label, isExpired: false };
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;

/**
 * Converts a datetime-local string ("YYYY-MM-DDTHH:mm") explicitly defined in
 * IST (Asia/Kolkata, fixed UTC+05:30) into an ISO-8601 UTC string.
 */
export function istInputToUtcIso(datetimeLocal: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(datetimeLocal.trim());
  if (!match) return null;
  const [, y, m, d, hh, mm] = match;
  const utcMs = Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm)) - IST_OFFSET_MS;
  return new Date(utcMs).toISOString();
}

export function utcIsoToIstInput(iso: string | null): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const ist = new Date(ms + IST_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())}T${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}`;
}

export function formatIstAndLocal(iso: string | null): { ist: string; local: string } {
  if (!iso) return { ist: 'Unscheduled', local: 'Unscheduled' };
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { ist: 'Unscheduled', local: 'Unscheduled' };
  return {
    ist: date.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) + ' IST',
    local: date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }),
  };
}
