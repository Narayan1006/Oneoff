import { Link } from 'react-router-dom';
import { apiClient } from '../api/client';
import type { ComponentSummary } from '../api/types';
import { Countdown } from './Countdown';

interface ComponentCardProps {
  item: ComponentSummary;
  previewBaseResolver?: (url: string) => string;
}

function StatusBadge({ item }: { item: ComponentSummary }) {
  if (item.status === 'AVAILABLE') {
    return (
      <span className="rounded-full bg-success-bg px-2.5 py-0.5 text-xs font-medium text-success">
        Live now
      </span>
    );
  }
  if (item.status === 'UPCOMING') {
    return (
      <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-xs font-medium text-ink">
        Dropping soon
      </span>
    );
  }
  if (item.status === 'HELD') {
    return (
      <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-xs font-medium text-ink-muted">
        Held
      </span>
    );
  }
  return (
    <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-medium text-ink">
      Acquired by @{item.acquiredBy ?? 'owner'}
    </span>
  );
}

export function ComponentCard({
  item,
  previewBaseResolver = (url) => apiClient.getPreviewUrl(url),
}: ComponentCardProps) {
  return (
    <article className="group flex flex-col overflow-hidden rounded-xl border border-border bg-surface-elevated transition hover:border-ink/30">
      <Link
        to={`/components/${item.id}`}
        className="block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <div className="aspect-[4/3] w-full overflow-hidden bg-surface-muted">
          <img
            src={previewBaseResolver(item.previewUrl)}
            alt={`${item.title} watermarked preview`}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        </div>
      </Link>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <Link
            to={`/components/${item.id}`}
            className="text-base font-semibold text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {item.title}
          </Link>
          <span className="shrink-0 rounded bg-surface-muted px-2 py-0.5 font-mono text-xs text-ink-muted">
            {item.category}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge item={item} />
          {item.status === 'UPCOMING' && item.dropAt && (
            <Countdown targetIso={item.dropAt} />
          )}
        </div>

        {item.tags.length > 0 && (
          <ul className="mt-auto flex flex-wrap gap-1.5 pt-1" aria-label="Component tags">
            {item.tags.slice(0, 4).map((tag) => (
              <li
                key={tag}
                className="rounded border border-border px-2 py-0.5 font-mono text-xs text-ink-muted"
              >
                #{tag}
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}
