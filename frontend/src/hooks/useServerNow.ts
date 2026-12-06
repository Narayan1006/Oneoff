import { useEffect, useState } from 'react';
import { getCurrentServerOffsetMs, getServerNowMs } from '../api/serverTime';

export function useServerNow(active: boolean = true, intervalMs: number = 1000): number {
  const [nowMs, setNowMs] = useState<number>(() => getServerNowMs(getCurrentServerOffsetMs()));

  useEffect(() => {
    setNowMs(getServerNowMs(getCurrentServerOffsetMs()));
    if (!active) {
      return;
    }
    const id = window.setInterval(() => {
      setNowMs(getServerNowMs(getCurrentServerOffsetMs()));
    }, intervalMs);

    return () => {
      window.clearInterval(id);
    };
  }, [active, intervalMs]);

  return nowMs;
}
