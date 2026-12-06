import { useState } from 'react';
import { apiClient, type ApiClient } from '../api/client';
import type { ComponentCategory, ComponentStatus, ComponentSummary } from '../api/types';
import { ComponentCard } from '../components/ComponentCard';
import { useAbortableQuery } from '../hooks/useAbortableQuery';

const CATEGORIES: Array<{ value: '' | ComponentCategory; label: string }> = [
  { value: '', label: 'All categories' },
  { value: 'navbar', label: 'Navbar' },
  { value: 'hero', label: 'Hero' },
  { value: 'card', label: 'Card' },
  { value: 'form', label: 'Form' },
  { value: 'footer', label: 'Footer' },
  { value: 'other', label: 'Other' },
];

const STATUSES: Array<{ value: '' | ComponentStatus; label: string }> = [
  { value: '', label: 'All statuses' },
  { value: 'AVAILABLE', label: 'Live now' },
  { value: 'UPCOMING', label: 'Dropping soon' },
  { value: 'ACQUIRED', label: 'Acquired' },
];

const MAX_PAGE_SIZE = 24;

interface DropFeedPageProps {
  client?: ApiClient;
}

function formatLocalDropTime(iso: string | null): string {
  if (!iso) return 'TBA';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'TBA';
  return date.toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function FeedSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3" aria-label="Loading components">
      {Array.from({ length: 6 }).map((_, idx) => (
        <div
          key={idx}
          className="overflow-hidden rounded-xl border border-border bg-surface-elevated"
        >
          <div className="aspect-[4/3] w-full animate-pulse bg-surface-muted" />
          <div className="space-y-3 p-4">
            <div className="h-5 w-2/3 animate-pulse rounded bg-surface-muted" />
            <div className="h-4 w-1/3 animate-pulse rounded bg-surface-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function DropFeedPage({ client = apiClient }: DropFeedPageProps) {
  const [status, setStatus] = useState<'' | ComponentStatus>('');
  const [category, setCategory] = useState<'' | ComponentCategory>('');
  const [page, setPage] = useState<number>(0);

  const { data, isLoading, error, retry } = useAbortableQuery(
    (signal) =>
      client.listComponents({
        status,
        category,
        page,
        size: Math.min(50, MAX_PAGE_SIZE),
        signal,
      }),
    [client, status, category, page],
  );

  const items: ComponentSummary[] = data?.content ?? [];
  const liveNow = items.filter((i) => i.status === 'AVAILABLE');
  const droppingSoon = items.filter((i) => i.status === 'UPCOMING');
  const acquired = items.filter((i) => i.status === 'ACQUIRED' || i.status === 'HELD');

  return (
    <div className="space-y-8 pt-8">
      <section aria-labelledby="feed-heading" className="space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 id="feed-heading" className="text-2xl font-semibold tracking-tight text-ink">
              Component Drops
            </h1>
            <p className="mt-1 text-sm text-ink-muted">
              Each UI component can be acquired by exactly one owner. Drop times are shown in your local time zone.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <div>
              <label htmlFor="filter-status" className="block text-xs font-medium text-ink-muted">
                Status
              </label>
              <select
                id="filter-status"
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value as '' | ComponentStatus);
                  setPage(0);
                }}
                className="mt-1 rounded-lg border border-border bg-surface-elevated px-3 py-2 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {STATUSES.map((s) => (
                  <option key={s.value || 'all'} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="filter-category" className="block text-xs font-medium text-ink-muted">
                Category
              </label>
              <select
                id="filter-category"
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value as '' | ComponentCategory);
                  setPage(0);
                }}
                className="mt-1 rounded-lg border border-border bg-surface-elevated px-3 py-2 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value || 'all'} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </section>

      {isLoading && <FeedSkeleton />}

      {!isLoading && Boolean(error) && (
        <div
          role="alert"
          className="rounded-xl border border-danger/20 bg-danger-bg p-6 text-sm text-danger"
        >
          <p className="font-medium">Unable to load component drops.</p>
          <button
            type="button"
            onClick={retry}
            className="mt-3 rounded-lg bg-accent px-4 py-2 text-xs font-medium text-accent-ink hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Retry
          </button>
        </div>
      )}

      {!isLoading && !error && items.length === 0 && (
        <div className="rounded-xl border border-border bg-surface-elevated p-10 text-center">
          <p className="text-base font-medium text-ink">No components match your filters.</p>
          <p className="mt-1 text-sm text-ink-muted">Try clearing a filter or checking back for the next drop.</p>
        </div>
      )}

      {!isLoading && !error && items.length > 0 && (
        <div className="space-y-10">
          {liveNow.length > 0 && (
            <section aria-labelledby="section-live">
              <h2 id="section-live" className="mb-4 text-lg font-semibold text-ink">
                Live now
              </h2>
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {liveNow.map((item) => (
                  <ComponentCard
                    key={item.id}
                    item={item}
                    previewBaseResolver={(url) => client.getPreviewUrl(url)}
                  />
                ))}
              </div>
            </section>
          )}

          {droppingSoon.length > 0 && (
            <section aria-labelledby="section-upcoming">
              <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
                <h2 id="section-upcoming" className="text-lg font-semibold text-ink">
                  Dropping soon
                </h2>
                <p className="text-xs text-ink-muted">
                  Local drop times ({Intl.DateTimeFormat().resolvedOptions().timeZone})
                </p>
              </div>
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {droppingSoon.map((item) => (
                  <div key={item.id} className="flex flex-col gap-1.5">
                    <ComponentCard
                      item={item}
                      previewBaseResolver={(url) => client.getPreviewUrl(url)}
                    />
                    <p className="px-1 text-xs text-ink-muted">
                      Drops {formatLocalDropTime(item.dropAt)}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {acquired.length > 0 && (
            <section aria-labelledby="section-acquired">
              <h2 id="section-acquired" className="mb-4 text-lg font-semibold text-ink">
                Acquired
              </h2>
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {acquired.map((item) => (
                  <ComponentCard
                    key={item.id}
                    item={item}
                    previewBaseResolver={(url) => client.getPreviewUrl(url)}
                  />
                ))}
              </div>
            </section>
          )}

          {data && data.totalPages > 1 && (
            <nav aria-label="Pagination" className="flex items-center justify-between border-t border-border pt-4">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="rounded-lg border border-border bg-surface-elevated px-3 py-1.5 text-sm font-medium text-ink disabled:opacity-40"
              >
                Previous
              </button>
              <span className="text-sm text-ink-muted">
                Page {data.page + 1} of {data.totalPages}
              </span>
              <button
                type="button"
                disabled={data.page + 1 >= data.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-lg border border-border bg-surface-elevated px-3 py-1.5 text-sm font-medium text-ink disabled:opacity-40"
              >
                Next
              </button>
            </nav>
          )}
        </div>
      )}
    </div>
  );
}
