import { useEffect, useRef, useState } from 'react';
import { formatCountdown } from '../api/serverTime';
import { useServerNow } from '../hooks/useServerNow';

interface CountdownProps {
  targetIso: string | null;
  labelPrefix?: string;
  onReachZero?: () => void;
}

export function Countdown({ targetIso, labelPrefix = 'Drops in', onReachZero }: CountdownProps) {
  const initial = formatCountdown(targetIso, useServerNow(false));
  const [stopped, setStopped] = useState<boolean>(initial.isExpired);
  const serverNowMs = useServerNow(!stopped, 1000);
  const parts = formatCountdown(targetIso, serverNowMs);
  const reachedZeroFired = useRef<boolean>(false);

  useEffect(() => {
    reachedZeroFired.current = false;
    setStopped(false);
  }, [targetIso]);

  useEffect(() => {
    setStopped(parts.isExpired);
    if (parts.isExpired && !reachedZeroFired.current) {
      reachedZeroFired.current = true;
      onReachZero?.();
    }
  }, [parts.isExpired, onReachZero]);

  // Announce to screen readers at a sensible 15s cadence (or on expiry), never every second.
  const [announcedText, setAnnouncedText] = useState<string>(() =>
    parts.isExpired ? `${labelPrefix} now` : `${labelPrefix} ${parts.label}`,
  );

  useEffect(() => {
    if (parts.isExpired) {
      setAnnouncedText(`${labelPrefix} now`);
      return;
    }
    const totalSeconds = Math.ceil(parts.remainingMs / 1000);
    if (totalSeconds % 15 === 0) {
      setAnnouncedText(`${labelPrefix} ${parts.label}`);
    }
  }, [parts.isExpired, parts.label, parts.remainingMs, labelPrefix]);

  return (
    <span className="inline-flex items-center font-mono text-xs text-ink">
      <span aria-hidden="true">
        {labelPrefix} {parts.label}
      </span>
      <span className="sr-only" aria-live="polite">
        {announcedText}
      </span>
    </span>
  );
}
