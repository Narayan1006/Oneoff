import { Link } from 'react-router-dom';
import { apiClient, type ApiClient } from '../api/client';
import { formatIstAndLocal } from '../api/serverTime';
import { useAbortableQuery } from '../hooks/useAbortableQuery';

interface AdminGalleryPageProps {
  client?: ApiClient;
}

export function AdminGalleryPage({ client = apiClient }: AdminGalleryPageProps) {
  const { data, isLoading, error, retry } = useAbortableQuery(
    (signal) => client.listComponents({ size: 50, signal }),
    [client],
  );

  const items = data?.content ?? [];

  return (
    <div className="mx-auto max-w-5xl space-y-6 pt-10">
      <div className="flex flex-col gap-4 border-b border-ink pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-muted">
            Curator tools
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Admin Console</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Manage component uploads, drop schedules, and current inventory.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            to="/admin/upload"
            className="rounded-full bg-accent px-4 py-2 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
          >
            Upload component
          </Link>
          <Link
            to="/admin/schedule"
            className="rounded-full border border-control-border bg-surface-elevated px-4 py-2 text-xs font-medium text-ink hover:bg-yellow-tint"
          >
            Drop schedule
          </Link>
        </div>
      </div>

      {isLoading && <p className="text-sm text-ink-muted">Loading component gallery…</p>}

      {!isLoading && Boolean(error) && (
        <div role="alert" className="rounded-xl border border-danger/20 bg-danger-bg p-4 text-sm text-danger">
          <p>Unable to load components.</p>
          <button
            type="button"
            onClick={retry}
            className="mt-2 rounded bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink"
          >
            Retry
          </button>
        </div>
      )}

      {!isLoading && !error && (
        <div className="space-y-3">
          {items.map((item) => {
            const times = formatIstAndLocal(item.dropAt);
            return (
              <article
                key={item.id}
                className="flex flex-col gap-3 rounded-xl border border-ink bg-surface-elevated p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-surface-muted px-2.5 py-0.5 font-mono text-xs text-ink">
                      {item.status}
                    </span>
                    <Link to={`/components/${item.id}`} className="font-semibold text-ink hover:underline">
                      {item.title}
                    </Link>
                    <span className="font-mono text-xs text-ink-muted">{item.category}</span>
                  </div>
                  <p className="text-xs text-ink-muted">
                    {item.status === 'ACQUIRED'
                      ? `Acquired by @${item.acquiredBy ?? 'owner'} (read-only)`
                      : `Drop: ${times.ist} (${times.local} local)`}
                  </p>
                </div>

                {item.status === 'UPCOMING' && (
                  <Link
                    to="/admin/schedule"
                    className="shrink-0 rounded-full border border-control-border bg-surface-elevated px-3.5 py-1.5 text-xs font-medium text-ink hover:bg-yellow-tint"
                  >
                    Manage schedule
                  </Link>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
