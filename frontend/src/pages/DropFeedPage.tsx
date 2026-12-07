import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiClient, type ApiClient } from '../api/client';
import type { ComponentCategory, ComponentStatus, ComponentSummary } from '../api/types';
import { ComponentCard } from '../components/ComponentCard';
import { useAbortableQuery } from '../hooks/useAbortableQuery';

const CATEGORIES: Array<{ value: '' | ComponentCategory; label: string }> = [
  { value: '', label: 'All' },
  { value: 'navbar', label: 'navbar' },
  { value: 'hero', label: 'hero' },
  { value: 'footer', label: 'footer' },
  { value: 'card', label: 'card' },
  { value: 'form', label: 'form' },
  { value: 'other', label: 'other' },
];

const STATUSES: Array<{ value: '' | ComponentStatus; label: string }> = [
  { value: '', label: 'All' },
  { value: 'AVAILABLE', label: 'Live now' },
  { value: 'UPCOMING', label: 'Dropping soon' },
  { value: 'ACQUIRED', label: 'Acquired' },
];

const VALID_STATUSES = new Set(['AVAILABLE', 'UPCOMING', 'ACQUIRED']);
const VALID_CATEGORIES = new Set(['navbar', 'hero', 'footer', 'card', 'form', 'other']);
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
    <div className="grid grid-cols-1 gap-8 md:grid-cols-3" aria-label="Loading components">
      {Array.from({ length: 4 }).map((_, idx) => (
        <div key={idx} className={idx === 0 ? 'md:col-span-3' : ''}>
          <div className="aspect-[4/3] w-full animate-pulse rounded-[20px] border border-border bg-surface-muted" />
          <div className="mt-3 space-y-2">
            <div className="h-5 w-1/2 animate-pulse rounded bg-surface-muted" />
            <div className="h-4 w-1/4 animate-pulse rounded bg-surface-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function DropFeedPage({ client = apiClient }: DropFeedPageProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawStatus = searchParams.get('status') || '';
  const rawCat = searchParams.get('category') || '';
  const status = (VALID_STATUSES.has(rawStatus) ? rawStatus : '') as '' | ComponentStatus;
  const category = (VALID_CATEGORIES.has(rawCat) ? rawCat : '') as '' | ComponentCategory;

  const [page, setPage] = useState<number>(0);
  const [showAllUpcoming, setShowAllUpcoming] = useState(false);

  const updateFilters = (nextStatus: '' | ComponentStatus, nextCategory: '' | ComponentCategory) => {
    const next = new URLSearchParams();
    if (nextStatus) next.set('status', nextStatus);
    if (nextCategory) next.set('category', nextCategory);
    setSearchParams(next, { replace: true });
    setPage(0);
    setShowAllUpcoming(nextStatus === 'UPCOMING');
  };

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

  const isExpandedUpcoming = showAllUpcoming || status === 'UPCOMING';
  const visibleUpcoming = isExpandedUpcoming ? droppingSoon : droppingSoon.slice(0, 6);
  const hasMoreUpcoming = !isExpandedUpcoming && (droppingSoon.length > 6 || (data ? data.totalPages > 1 : false));

  return (
    <div className="space-y-14 pt-10 md:space-y-20 md:pt-14">
      <section aria-labelledby="feed-heading" className="space-y-6">
        <div className="max-w-xl">
          <h1 id="feed-heading" className="text-4xl font-semibold tracking-tight text-ink sm:text-5xl">
            Today&apos;s{' '}
            <span className="marker-highlight whitespace-nowrap font-serif text-[1.08em] font-normal italic">
              drops
            </span>
          </h1>
          <p className="mt-3 text-base text-ink-muted sm:text-lg">
            Every component has exactly one owner. Drop times are shown in your local time zone.
          </p>
        </div>

        <div className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
            <span className="shrink-0 text-xs font-medium text-ink-muted">Status</span>
            <div
              role="group"
              aria-label="Filter by status"
              className="no-scrollbar flex items-center gap-2 overflow-x-auto py-1"
            >
              {STATUSES.map((s) => {
                const selected = status === s.value;
                return (
                  <button
                    key={s.value || 'all-status'}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => updateFilters(s.value, category)}
                    className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs transition-colors ${
                      selected
                        ? 'border border-ink bg-yellow-tint font-medium text-ink'
                        : 'border border-control-border bg-surface-elevated text-ink hover:bg-surface-muted'
                    }`}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
            <span className="shrink-0 text-xs font-medium text-ink-muted">Category</span>
            <div
              role="group"
              aria-label="Filter by category"
              className="no-scrollbar flex items-center gap-2 overflow-x-auto py-1"
            >
              {CATEGORIES.map((c) => {
                const selected = category === c.value;
                return (
                  <button
                    key={c.value || 'all-cat'}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => updateFilters(status, c.value)}
                    className={`shrink-0 rounded-full px-3.5 py-1.5 font-mono text-xs transition-colors ${
                      selected
                        ? 'border border-ink bg-yellow-tint font-medium text-ink'
                        : 'border border-control-border bg-surface-elevated text-ink hover:bg-surface-muted'
                    }`}
                  >
                    {c.label}
                  </button>
                );
              })}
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

              <ComponentCard
                item={liveNow[0]}
                featured
                previewBaseResolver={(url) => client.getPreviewUrl(url)}
              />

              {liveNow.length > 1 && (
                <div className="mt-12 grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-3">
                  {liveNow.slice(1).map((item) => (
                    <ComponentCard
                      key={item.id}
                      item={item}
                      previewBaseResolver={(url) => client.getPreviewUrl(url)}
                    />
                  ))}
                </div>
              )}
            </section>
          )}

          {visibleUpcoming.length > 0 && (
            <section aria-labelledby="section-upcoming" className="border-t border-border pt-10">
              <div className="mb-8 flex flex-col gap-2 sm:flex-row sm:items-baseline sm:justify-between">
                <div className="flex items-baseline gap-3">
                  <span className="font-mono text-xs tabular-nums text-ink-muted">02</span>
                  <h2 id="section-upcoming" className="text-xl font-semibold tracking-tight text-ink">
                    Dropping soon
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <p className="text-xs text-ink-muted">
                    Local drop times ({Intl.DateTimeFormat().resolvedOptions().timeZone})
                  </p>
                  {hasMoreUpcoming && (
                    <button
                      type="button"
                      onClick={() => updateFilters('UPCOMING', category)}
                      className="rounded-full border border-control-border bg-surface-elevated px-3.5 py-1 text-xs font-medium text-ink hover:bg-surface-muted"
                    >
                      See all upcoming
                    </button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-3">
                {visibleUpcoming.map((item) => (
                  <div key={item.id} className="flex flex-col gap-1.5">
                    <ComponentCard
                      item={item}
                      previewBaseResolver={(url) => client.getPreviewUrl(url)}
                    />
                    <p className="px-1 font-mono text-xs tabular-nums text-ink-muted">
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
                className="rounded-full border border-control-border bg-surface-elevated px-4 py-2 text-xs font-medium text-ink disabled:opacity-40"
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
                className="rounded-full border border-control-border bg-surface-elevated px-4 py-2 text-xs font-medium text-ink disabled:opacity-40"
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
