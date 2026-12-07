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
    <div className="grid grid-cols-1 gap-8 md:grid-cols-2" aria-label="Loading components">
      {Array.from({ length: 4 }).map((_, idx) => (
        <div
          key={idx}
          className={`overflow-hidden rounded-[20px] border border-border bg-surface-elevated p-3 ${
            idx === 0 ? 'md:col-span-2' : ''
          }`}
        >
          <div className="aspect-[4/3] w-full animate-pulse rounded-[14px] bg-surface-muted" />
          <div className="space-y-3 p-4">
            <div className="h-5 w-1/2 animate-pulse rounded bg-surface-muted" />
            <div className="h-4 w-1/4 animate-pulse rounded bg-surface-muted" />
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
    <div className="space-y-16 pt-12 md:space-y-24 md:pt-16">
      <section aria-labelledby="feed-heading" className="space-y-6">
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div className="max-w-xl">
            <h1 id="feed-heading" className="text-4xl font-semibold tracking-tight text-ink sm:text-5xl">
              Today&apos;s <span className="marker-highlight font-serif font-normal italic">drops</span>
            </h1>
            <p className="mt-3 text-base text-ink-muted sm:text-lg">
              Every component has exactly one owner. Drop times are shown in your local time zone.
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
                className="mt-1.5 rounded-[12px] border border-border bg-surface-elevated px-3.5 py-2 text-sm text-ink"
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
                className="mt-1.5 rounded-[12px] border border-border bg-surface-elevated px-3.5 py-2 text-sm text-ink"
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
          className="rounded-[20px] border border-danger/20 bg-danger-bg p-8 text-sm text-danger"
        >
          <p className="text-base font-medium">We could not load the drops. Try again.</p>
          <button
            type="button"
            onClick={retry}
            className="mt-4 rounded-full bg-accent px-5 py-2 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
          >
            Retry
          </button>
        </div>
      )}

      {!isLoading && !error && items.length === 0 && (
        <div className="rounded-[20px] border border-border bg-surface-elevated p-12 text-center">
          <p className="text-base font-medium text-ink">No components match your filters.</p>
          <p className="mt-1.5 text-sm text-ink-muted">Nothing live right now. Check back for the next drop.</p>
        </div>
      )}

      {!isLoading && !error && items.length > 0 && (
        <div className="space-y-16 md:space-y-24">
          {liveNow.length > 0 && (
            <section aria-labelledby="section-live" className="border-t border-border pt-10">
              <div className="mb-8 flex items-baseline gap-3">
                <span className="font-mono text-xs tabular-nums text-ink-muted">01</span>
                <h2 id="section-live" className="text-xl font-semibold tracking-tight text-ink">
                  Live now
                </h2>
              </div>
              <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
                {liveNow.map((item, idx) => (
                  <ComponentCard
                    key={item.id}
                    item={item}
                    featured={idx === 0}
                    previewBaseResolver={(url) => client.getPreviewUrl(url)}
                  />
                ))}
              </div>
            </section>
          )}

          {droppingSoon.length > 0 && (
            <section aria-labelledby="section-upcoming" className="border-t border-border pt-10">
              <div className="mb-8 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
                <div className="flex items-baseline gap-3">
                  <span className="font-mono text-xs tabular-nums text-ink-muted">02</span>
                  <h2 id="section-upcoming" className="text-xl font-semibold tracking-tight text-ink">
                    Dropping soon
                  </h2>
                </div>
                <p className="text-xs text-ink-muted">
                  Local drop times ({Intl.DateTimeFormat().resolvedOptions().timeZone})
                </p>
              </div>
              <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
                {droppingSoon.map((item) => (
                  <div key={item.id} className="flex flex-col gap-2">
                    <ComponentCard
                      item={item}
                      previewBaseResolver={(url) => client.getPreviewUrl(url)}
                    />
                    <p className="px-2 font-mono text-xs tabular-nums text-ink-muted">
                      Drops {formatLocalDropTime(item.dropAt)}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {acquired.length > 0 && (
            <section aria-labelledby="section-acquired" className="border-t border-border pt-10">
              <div className="mb-4 flex items-baseline gap-3">
                <span className="font-mono text-xs tabular-nums text-ink-muted">03</span>
                <h2 id="section-acquired" className="text-xl font-semibold tracking-tight text-ink">
                  Acquired
                </h2>
              </div>
              <div>
                {acquired.map((item) => (
                  <ComponentCard
                    key={item.id}
                    item={item}
                    variant="row"
                    previewBaseResolver={(url) => client.getPreviewUrl(url)}
                  />
                ))}
              </div>
            </section>
          )}

          {data && data.totalPages > 1 && (
            <nav aria-label="Pagination" className="flex items-center justify-between border-t border-border pt-6">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="rounded-full border border-border bg-surface-elevated px-4 py-2 text-xs font-medium text-ink disabled:opacity-40"
              >
                Previous
              </button>
              <span className="font-mono text-xs tabular-nums text-ink-muted">
                Page {data.page + 1} of {data.totalPages}
              </span>
              <button
                type="button"
                disabled={data.page + 1 >= data.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-full border border-border bg-surface-elevated px-4 py-2 text-xs font-medium text-ink disabled:opacity-40"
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
