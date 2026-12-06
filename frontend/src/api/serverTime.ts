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
