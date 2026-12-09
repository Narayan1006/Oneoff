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
      <span className="inline-flex min-h-7 items-center gap-2 rounded-full bg-success-bg px-3 text-xs font-semibold text-ink">
        <span className="h-2 w-2 rounded-full bg-success" aria-hidden="true" />
        Live now
      </span>
    );
  }
  if (item.status === 'UPCOMING') {
    return (
      <span className="inline-flex min-h-7 items-center gap-2 rounded-full bg-warning-bg px-3 text-xs font-semibold text-ink">
        <span className="h-2 w-2 rounded-full bg-warning" aria-hidden="true" />
        Dropping soon
      </span>
    );
  }
  if (item.status === 'HELD') {
    return (
      <span className="inline-flex min-h-7 items-center gap-2 rounded-full bg-warning-bg px-3 text-xs font-semibold text-ink">
        <span className="h-2 w-2 rounded-full bg-warning" aria-hidden="true" />
        Held
      </span>
    );
  }
  return (
    <span className="inline-flex min-h-7 items-center rounded-full bg-[#EEECE4] px-3 text-xs font-medium text-ink">
      Acquired by <span className="ml-1 font-serif text-[1.08em] italic">@{item.acquiredBy ?? 'owner'}</span>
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
                src={item.previewUrl ? previewBaseResolver(item.previewUrl) : ''}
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

  if (featured) {
    return (
      <article className="animate-fade-up group grid grid-cols-1 lg:grid-cols-12">
        <Link to={`/components/${item.id}`} className="block lg:col-span-8">
          <div className="aspect-[4/3] w-full overflow-hidden rounded-[20px] border border-border bg-surface-elevated transition-[transform,box-shadow] duration-200 motion-reduce:transition-none group-hover:-translate-y-0.5 group-hover:shadow-[var(--shadow-soft)]">
            <img
              src={item.previewUrl ? previewBaseResolver(item.previewUrl) : ''}
              alt={`${item.title} watermarked preview`}
              className="h-full w-full object-cover"
            />
          </div>
        </Link>

        <div className="flex flex-col justify-between border-x border-b border-ink bg-surface-elevated p-6 lg:col-span-4 lg:border-l-0 lg:border-t">
          <div>
            <div className="mb-8 flex items-center justify-between gap-3">
              <span className="font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">
                {item.category}
              </span>
              <StatusChip item={item} />
            </div>

            <Link
              to={`/components/${item.id}`}
              className="block text-3xl font-semibold leading-[1.05] tracking-[-0.015em] text-ink hover:underline sm:text-4xl"
            >
              {item.title}
            </Link>

            <p className="mt-4 line-clamp-3 text-sm leading-6 text-ink-muted">
              {item.description}
            </p>
          </div>

          <div className="mt-8">
            {item.tags && item.tags.length > 0 && (
              <ul className="flex flex-wrap gap-2" aria-label="Component tags">
                {item.tags.slice(0, 4).map((tag) => (
                  <li
                    key={tag}
                    className="rounded-full border border-border bg-surface-elevated px-2.5 py-1 font-mono text-xs uppercase tracking-[0.08em] text-ink-muted"
                  >
                    {tag}
                  </li>
                ))}
              </ul>
            )}

            <Link
              to={`/components/${item.id}`}
              className="mt-6 flex min-h-11 w-full items-center justify-between border-t border-ink pt-4 text-sm font-semibold text-ink hover:text-accent-detail"
            >
              <span>Open edition</span>
              <span className="text-base" aria-hidden="true">↗</span>
            </Link>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className="animate-fade-up group flex flex-col gap-3.5">
      <Link to={`/components/${item.id}`} className="block">
        <div className="aspect-[4/3] w-full overflow-hidden rounded-[20px] border border-border bg-surface-elevated transition-[transform,border-color] duration-200 motion-reduce:transition-none group-hover:-translate-y-0.5 group-hover:border-ink/25">
          <img
            src={item.previewUrl ? previewBaseResolver(item.previewUrl) : ''}
            alt={`${item.title} watermarked preview`}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        </div>
      </Link>

      <div className="flex flex-1 flex-col gap-2 px-1">
        <div className="flex items-start justify-between gap-3">
          <Link to={`/components/${item.id}`} className="text-base font-medium tracking-tight text-ink hover:underline">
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
              className="font-mono text-base font-medium tabular-nums text-ink"
            />
          )}
        </div>

        {item.tags && item.tags.length > 0 && (
          <ul className="mt-auto flex flex-wrap gap-1.5 pt-1" aria-label="Component tags">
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
