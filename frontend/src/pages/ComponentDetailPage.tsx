import { Link, useParams } from 'react-router-dom';
import { apiClient, type ApiClient } from '../api/client';
import { useAuth } from '../auth/authContext';
import { Countdown } from '../components/Countdown';
import { useAbortableQuery } from '../hooks/useAbortableQuery';

interface ComponentDetailPageProps {
  client?: ApiClient;
}

function formatLocalDateTime(iso: string | null): string {
  if (!iso) return 'TBA';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'TBA';
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function ComponentDetailPage({ client = apiClient }: ComponentDetailPageProps) {
  const { id = '' } = useParams<{ id: string }>();
  const { user } = useAuth();

  const { data: item, isLoading, error, retry } = useAbortableQuery(
    (signal) => client.getComponent(id, signal),
    [client, id],
  );

  const quotaQuery = useAbortableQuery(
    (signal) => (user ? client.getMyQuota(signal) : Promise.resolve(null)),
    [client, user?.id],
  );

  if (isLoading) {
    return (
      <div className="mx-auto max-w-4xl space-y-6 pt-8" aria-label="Loading component details">
        <div className="aspect-[4/3] w-full animate-pulse rounded-xl bg-surface-muted" />
        <div className="h-8 w-1/2 animate-pulse rounded bg-surface-muted" />
        <div className="h-20 w-full animate-pulse rounded bg-surface-muted" />
      </div>
    );
  }

  if (error || !item) {
    return (
      <div className="mx-auto max-w-2xl pt-12">
        <div role="alert" className="rounded-xl border border-danger/20 bg-danger-bg p-6 text-sm text-danger">
          <p className="font-medium">Could not load this component.</p>
          <div className="mt-4 flex gap-3">
            <button
              type="button"
              onClick={retry}
              className="rounded-lg bg-accent px-4 py-2 text-xs font-medium text-accent-ink hover:bg-accent-hover"
            >
              Retry
            </button>
            <Link to="/" className="rounded-lg border border-border bg-surface-elevated px-4 py-2 text-xs font-medium text-ink">
              Back to drops
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <article className="mx-auto max-w-4xl space-y-8 pt-8">
      <div>
        <Link to="/" className="text-sm font-medium text-ink-muted hover:text-ink">
          ← Back to drops
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-8 md:grid-cols-5">
        <div className="md:col-span-3">
          <div className="aspect-[4/3] w-full overflow-hidden rounded-xl border border-border bg-surface-muted">
            <img
              src={client.getPreviewUrl(item.previewUrl)}
              alt={`${item.title} watermarked preview`}
              className="h-full w-full object-cover"
            />
          </div>
          <p className="mt-2 text-xs text-ink-muted">
            Watermarked public preview. Source archive is delivered only to the single verified owner.
          </p>
        </div>

        <div className="space-y-5 md:col-span-2">
          <div>
            <span className="rounded bg-surface-muted px-2 py-0.5 font-mono text-xs text-ink-muted">
              {item.category}
            </span>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">{item.title}</h1>
            <p className="mt-3 text-sm leading-relaxed text-ink-muted">{item.description}</p>
          </div>

          {item.tags.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label="Component tags">
              {item.tags.map((tag) => (
                <li
                  key={tag}
                  className="rounded border border-border bg-surface-elevated px-2.5 py-0.5 font-mono text-xs text-ink-muted"
                >
                  #{tag}
                </li>
              ))}
            </ul>
          )}

          <div className="rounded-xl border border-border bg-surface-elevated p-4 space-y-3">
            <div className="text-sm font-medium text-ink">
              {item.status === 'ACQUIRED' && (
                <span>Acquired by @{item.acquiredBy ?? 'owner'}</span>
              )}
              {item.status === 'AVAILABLE' && <span className="text-success">Live now — Available</span>}
              {item.status === 'UPCOMING' && (
                <div className="space-y-1">
                  <div>Dropping soon</div>
                  <Countdown targetIso={item.dropAt} />
                  <p className="text-xs text-ink-muted">
                    Local drop time: {formatLocalDateTime(item.dropAt)}
                  </p>
                </div>
              )}
              {item.status === 'HELD' && <span className="text-ink-muted">Currently held</span>}
            </div>

            {user && quotaQuery.data && (
              <p className="text-xs text-ink-muted">
                Your 7-day quota: {quotaQuery.data.used} / {quotaQuery.data.limit} claims used
              </p>
            )}

            <button
              type="button"
              disabled
              className="w-full cursor-not-allowed rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-accent-ink opacity-50"
            >
              Hold component
            </button>

            {!user && (
              <p className="text-center text-xs text-ink-muted">
                <Link to="/login" className="font-medium text-ink underline underline-offset-4">
                  Log in to claim
                </Link>{' '}
                (claim actions arrive in the next step).
              </p>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
