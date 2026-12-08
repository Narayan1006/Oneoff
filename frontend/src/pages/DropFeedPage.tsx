import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiClient, type ApiClient } from '../api/client';
import type { ComponentCategory, ComponentStatus, ComponentSummary } from '../api/types';
import { ComponentCard } from '../components/ComponentCard';
import { Countdown } from '../components/Countdown';
import { OutageRetryState } from '../components/OutageRetryState';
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

export const SHOW_UPCOMING_PREVIEWS = false;

interface DropFeedPageProps {
  client?: ApiClient;
  showUpcomingPreviews?: boolean;
}

function getViewerTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function formatLocalDropTime(iso: string | null, timeZone: string): string {
  if (!iso) return 'TBA';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'TBA';
  return date.toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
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

export function DropFeedPage({
  client = apiClient,
  showUpcomingPreviews = SHOW_UPCOMING_PREVIEWS,
}: DropFeedPageProps) {
  const viewerTimeZone = getViewerTimeZone();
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
    <div className="space-y-8 pt-6 md:space-y-10 md:pt-8">
      <section aria-labelledby="feed-heading" className="space-y-6">
        <div className="grid gap-8 md:grid-cols-[1.45fr_0.55fr] md:items-end">
          <div>
            <p className="mb-4 font-mono text-xs uppercase tracking-[0.16em] text-ink-muted">
              The component bulletin
            </p>
            <h1 id="feed-heading" className="max-w-4xl text-5xl font-semibold leading-[0.94] tracking-[-0.02em] text-ink sm:text-7xl">
              One thing.{' '}
              <span className="marker-highlight whitespace-nowrap font-serif font-normal italic">
                One owner.
              </span>
            </h1>
          </div>
          <div className="border-l border-ink pl-5 md:pb-1">
            <p className="text-sm leading-6 text-ink-muted sm:text-base">
              Every component has exactly one owner. Drop times are shown in your local time zone.
            </p>
          </div>
        </div>

        <div className="grid gap-4 border-y border-ink py-4 md:grid-cols-[64px_1fr]">
          <span className="pt-2.5 font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">
            Index
          </span>
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <span className="sr-only">Status</span>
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
                      className={`min-h-10 shrink-0 rounded-full border px-4 text-xs font-semibold transition-colors ${
                        selected
                          ? 'border-ink bg-ink text-white'
                          : 'border-control-border bg-surface-elevated text-ink hover:bg-surface-muted'
                      }`}
                    >
                      {s.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-3">
              <span className="sr-only">Category</span>
              <div
                role="group"
                aria-label="Filter by category"
                className="no-scrollbar flex items-center gap-5 overflow-x-auto py-1"
              >
                {CATEGORIES.map((c) => {
                  const selected = category === c.value;
                  return (
                    <button
                      key={c.value || 'all-cat'}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => updateFilters(status, c.value)}
                      className={`min-h-8 shrink-0 border-b font-mono text-xs font-medium transition-colors ${
                        selected
                          ? 'border-ink text-ink'
                          : 'border-transparent text-ink-muted hover:text-ink'
                      }`}
                    >
                      {c.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {isLoading && <FeedSkeleton />}

      {!isLoading && Boolean(error) && (
        <OutageRetryState message="We could not load the drops. Try again." onRetry={retry} />
      )}

      {!isLoading && !error && items.length === 0 && (
        <div className="rounded-[20px] border border-border bg-surface-elevated p-12 text-center">
          <p className="text-base font-medium text-ink">No components match your filters.</p>
          <p className="mt-1.5 text-sm text-ink-muted">Nothing live right now. Check back for the next drop.</p>
        </div>
      )}

      {!isLoading && !error && items.length > 0 && (
        <div className="space-y-10 md:space-y-12">
          {liveNow.length > 0 && (
            <section aria-labelledby="section-live">
              <div className="mb-5 flex items-baseline justify-between border-b border-ink pb-3">
                <div className="flex items-baseline gap-3">
                  <span className="font-mono text-xs tabular-nums text-ink-muted">01</span>
                  <h2 id="section-live" className="text-2xl font-semibold tracking-[-0.015em] text-ink">
                    Live now
                  </h2>
                </div>
                <span className="font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">
                  {liveNow.length} available
                </span>
              </div>

              <ComponentCard
                item={liveNow[0]}
                featured
                previewBaseResolver={(url) => client.getPreviewUrl(url)}
              />

              {liveNow.length > 1 && (
                <div className="mt-6 border-t border-ink">
                  {liveNow.slice(1).map((item, idx) => (
                    <article
                      key={item.id}
                      className="group relative grid grid-cols-[44px_1fr_auto] items-center gap-4 border-b border-border py-4 transition-colors hover:bg-surface-elevated/60"
                    >
                      <span className="font-mono text-xs tabular-nums text-ink-muted">
                        {String(idx + 2).padStart(2, '0')}
                      </span>
                      <div className="min-w-0">
                        <Link
                          to={`/components/${item.id}`}
                          className="block truncate text-base font-semibold text-ink hover:underline"
                        >
                          {item.title}
                        </Link>
                        <span className="font-mono text-xs uppercase tracking-[0.08em] text-ink-muted">
                          {item.category}
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-success-bg px-3 py-1 text-xs font-medium text-success">
                        <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
                        Available
                      </span>
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute right-28 top-1/2 z-20 hidden w-44 -translate-y-1/2 overflow-hidden rounded-xl border border-ink bg-surface-elevated opacity-0 shadow-[var(--shadow-soft)] transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 md:block"
                      >
                        <img
                          src={client.getPreviewUrl(item.previewUrl)}
                          alt=""
                          className="aspect-[4/3] w-full object-cover"
                        />
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}

          {visibleUpcoming.length > 0 && (
            <section
              aria-labelledby="section-upcoming"
              className="relative left-1/2 w-screen -translate-x-1/2 border-y border-ink bg-accent-tint px-5 py-10 sm:px-8 lg:px-10 md:py-12"
            >
              <div className="mx-auto max-w-[1440px]">
              <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div className="flex items-baseline gap-3">
                  <span className="font-mono text-xs tabular-nums text-ink-muted">02</span>
                  <h2 id="section-upcoming" className="text-4xl font-semibold leading-none tracking-[-0.02em] text-ink sm:text-5xl">
                    Dropping soon
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <p className="text-xs text-ink-muted">
                    Local drop times ({viewerTimeZone})
                  </p>
                  {hasMoreUpcoming && (
                    <button
                      type="button"
                      onClick={() => updateFilters('UPCOMING', category)}
                      className="rounded-full border border-ink bg-surface-elevated px-4 py-1.5 text-xs font-semibold text-ink hover:bg-surface"
                    >
                      See all upcoming
                    </button>
                  )}
                </div>
              </div>
              {showUpcomingPreviews ? (
                <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-3">
                  {visibleUpcoming.map((item) => (
                    <div key={item.id} className="flex flex-col gap-1.5">
                      <ComponentCard
                        item={item}
                        previewBaseResolver={(url) => client.getPreviewUrl(url)}
                      />
                      <p className="px-1 font-mono text-xs tabular-nums text-ink-muted">
                        Drops {formatLocalDropTime(item.dropAt, viewerTimeZone)}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="border-t border-ink">
                  {visibleUpcoming.map((item, idx) => (
                    <article
                      key={item.id}
                      className="grid grid-cols-[44px_1fr] gap-4 border-b border-ink/20 py-4 sm:grid-cols-[44px_1fr_auto] sm:items-center"
                    >
                      <span className="font-mono text-xs tabular-nums text-ink-muted">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0">
                        <span className="font-mono text-xs uppercase tracking-[0.12em] text-ink-muted">
                          {item.category}
                        </span>
                        <Link
                          to={`/components/${item.id}`}
                          className="mt-0.5 block truncate text-lg font-semibold text-ink hover:underline"
                        >
                          {item.title}
                        </Link>
                      </div>
                      <div className="col-start-2 text-left sm:col-start-3 sm:text-right">
                        <Countdown
                          targetIso={item.dropAt}
                          className="font-mono text-xl font-semibold tabular-nums text-ink"
                        />
                        <p className="font-mono text-xs tabular-nums text-ink-muted">
                          Drops {formatLocalDropTime(item.dropAt, viewerTimeZone)}
                        </p>
                      </div>
                    </article>
                  ))}
                </div>
              )}
              </div>
            </section>
          )}

          {acquired.length > 0 && (
            <section aria-labelledby="section-acquired" className="grid gap-8 pt-4 lg:grid-cols-[0.42fr_1fr]">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">
                  Permanent record
                </p>
                <div className="mt-3 flex items-baseline gap-3">
                  <span className="font-mono text-xs tabular-nums text-ink-muted">03</span>
                  <h2 id="section-acquired" className="text-3xl font-semibold tracking-[-0.015em] text-ink sm:text-4xl">
                    Acquired
                  </h2>
                </div>
              </div>
              <div className="border-t border-ink">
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
