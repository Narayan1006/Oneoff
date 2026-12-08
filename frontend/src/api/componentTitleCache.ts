import { useEffect, useState } from 'react';
import type { ApiClient } from './client';

const titleCache = new Map<string, string>();
const inflight = new Map<string, Promise<string>>();

export function clearComponentTitleCache(): void {
  titleCache.clear();
  inflight.clear();
}

export async function fetchComponentTitle(client: ApiClient, id: string): Promise<string> {
  const cached = titleCache.get(id);
  if (cached !== undefined) return cached;

  const existing = inflight.get(id);
  if (existing) return existing;

  const p = client
    .getComponent(id)
    .then((comp) => {
      const title = comp?.title?.trim() ? comp.title : 'Removed component';
      titleCache.set(id, title);
      return title;
    })
    .catch(() => {
      titleCache.set(id, 'Removed component');
      return 'Removed component';
    })
    .finally(() => {
      inflight.delete(id);
    });

  inflight.set(id, p);
  return p;
}

export function useComponentTitles(ids: string[], client: ApiClient): Record<string, string> {
  const uniqueKey = Array.from(new Set(ids.filter(Boolean))).sort().join(',');
  const [titles, setTitles] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const id of ids) {
      const hit = titleCache.get(id);
      if (hit !== undefined) initial[id] = hit;
    }
    return initial;
  });

  useEffect(() => {
    if (!uniqueKey) return;
    let active = true;
    const uniqueIds = uniqueKey.split(',');
    Promise.all(
      uniqueIds.map(async (id) => {
        const title = await fetchComponentTitle(client, id);
        return [id, title] as const;
      }),
    ).then((entries) => {
      if (!active) return;
      setTitles((prev) => {
        const next = { ...prev };
        for (const [id, title] of entries) {
          next[id] = title;
        }
        return next;
      });
    });
    return () => {
      active = false;
    };
  }, [uniqueKey, client]);

  return titles;
}
