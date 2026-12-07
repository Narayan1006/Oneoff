import { Link } from 'react-router-dom';
import { apiClient } from '../api/client';
import type { ComponentSummary } from '../api/types';
import { Countdown } from './Countdown';

interface ComponentCardProps {
  item: ComponentSummary;
  previewBaseResolver?: (url: string) => string;
  featured?: boolean;
  variant?: 'card' | 'row';
}

function StatusChip({ item }: { item: ComponentSummary }) {
  if (item.status === 'AVAILABLE') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-xs font-medium text-ink">
        <span className="h-2 w-2 rounded-full bg-accent-detail" aria-hidden="true" />
        Live now
      </span>
    );
  }
  if (item.status === 'UPCOMING') {
    return (
      <span className="inline-flex items-center rounded-full border border-border bg-surface px-3 py-1 text-xs font-medium text-ink-muted">
        Dropping soon
      </span>
    );
  }
  if (item.status === 'HELD') {
    return (
      <span className="inline-flex items-center rounded-full border border-border bg-surface-muted px-3 py-1 text-xs font-medium text-ink-muted">
        Held
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full border border-border bg-surface px-3 py-1 text-xs font-medium text-ink">
      Acquired by <span className="ml-1 font-serif text-sm italic">@{item.acquiredBy ?? 'owner'}</span>
    </span>
  );
}

export function ComponentCard({
  item,
  previewBaseResolver = (url) => apiClient.getPreviewUrl(url),
  featured = false,
  variant = 'card',
}: ComponentCardProps) {
  if (variant === 'row') {
    return (
      <article className="animate-fade-up flex flex-col justify-between gap-4 border-b border-border py-5 sm:flex-row sm:items-center">
        <div className="flex items-center gap-4">
          <Link to={`/components/${item.id}`} className="shrink-0">
            <div className="aspect-[4/3] w-24 overflow-hidden rounded-[12px] border border-border bg-surface-elevated">
              <img
                src={previewBaseResolver(item.previewUrl)}
                alt={`${item.title} watermarked preview`}
                loading="lazy"
                className="h-full w-full object-cover"
              />
            </div>
          </Link>
          <div>
            <Link to={`/components/${item.id}`} className="text-base font-medium text-ink hover:underline">
              {item.title}
            </Link>
            <p className="mt-0.5 font-mono text-xs text-ink-muted">{item.category}</p>
          </div>
        </div>
        <div className="shrink-0">
          <StatusChip item={item} />
        </div>
      </article>
    );
  }

  return (
    <article
      className={`animate-fade-up group flex flex-col overflow-hidden rounded-[20px] border border-border bg-surface-elevated transition hover:-translate-y-0.5 hover:shadow-[0_6px_20px_rgba(28,26,20,0.06)] ${
        featured ? 'md:col-span-2' : ''
      }`}
    >
      <Link to={`/components/${item.id}`} className="block p-3 pb-0">
        <div className="aspect-[4/3] w-full overflow-hidden rounded-[14px] border border-border bg-surface">
          <img
            src={previewBaseResolver(item.previewUrl)}
            alt={`${item.title} watermarked preview`}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        </div>
      </Link>

      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex items-start justify-between gap-3">
          <Link to={`/components/${item.id}`} className="text-lg font-medium tracking-tight text-ink hover:underline">
            {item.title}
          </Link>
          <span className="shrink-0 rounded-full border border-border px-2.5 py-0.5 font-mono text-xs text-ink-muted">
            {item.category}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <StatusChip item={item} />
          {item.status === 'UPCOMING' && item.dropAt && (
            <Countdown
              targetIso={item.dropAt}
              labelPrefix="Drops in"
              className="font-mono text-xl font-medium tabular-nums text-ink"
            />
          )}
        </div>

        {item.tags.length > 0 && (
          <ul className="mt-auto flex flex-wrap gap-1.5 pt-2" aria-label="Component tags">
            {item.tags.slice(0, 4).map((tag) => (
              <li
                key={tag}
                className="rounded-full bg-surface-muted px-2.5 py-0.5 font-mono text-xs text-ink-muted"
              >
                {tag}
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}
