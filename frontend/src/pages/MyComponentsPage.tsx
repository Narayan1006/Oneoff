import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient, type ApiClient } from '../api/client';
import { mapApiError, type MappedErrorInfo } from '../api/errors';
import { useAbortableQuery } from '../hooks/useAbortableQuery';

interface MyComponentsPageProps {
  client?: ApiClient;
}

export function MyComponentsPage({ client = apiClient }: MyComponentsPageProps) {
  const { data: items, isLoading, error, retry } = useAbortableQuery(
    (signal) => client.listMyComponents(signal),
    [client],
  );

  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<MappedErrorInfo | null>(null);
  const [downloadStatus, setDownloadStatus] = useState<string | null>(null);
  const statusRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef<boolean>(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if ((downloadStatus || downloadError) && statusRef.current) {
      statusRef.current.focus();
    }
  }, [downloadStatus, downloadError]);

  async function handleDownload(componentId: string, title: string) {
    if (downloadingId) return;
    setDownloadingId(componentId);
    setDownloadError(null);
    setDownloadStatus(null);

    try {
      const result = await client.downloadComponent(componentId);
      const url = URL.createObjectURL(result.blob);
      try {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = result.filename;
        anchor.style.display = 'none';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } finally {
        URL.revokeObjectURL(url);
      }
      if (!mountedRef.current) return;
      setDownloadStatus(`Downloaded ${title} (${result.filename}).`);
      retry();
    } catch (err) {
      if (!mountedRef.current) return;
      setDownloadError(mapApiError(err));
    } finally {
      if (mountedRef.current) setDownloadingId(null);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 pt-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">My Components</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Personalized licensed source archives for components you own.
        </p>
      </div>

      {(downloadStatus || downloadError) && (
        <div
          ref={statusRef}
          tabIndex={-1}
          role="status"
          aria-live="polite"
          className="rounded-xl border border-border bg-surface-elevated p-4 text-sm outline-none"
        >
          {downloadError ? (
            <p className="text-danger">{downloadError.message}</p>
          ) : (
            <p className="text-success">{downloadStatus}</p>
          )}
        </div>
      )}

      {isLoading && <p className="text-sm text-ink-muted">Loading your components…</p>}

      {!isLoading && Boolean(error) && (
        <div role="alert" className="rounded-xl border border-danger/20 bg-danger-bg p-4 text-sm text-danger">
          <p>Unable to load owned components.</p>
          <button
            type="button"
            onClick={retry}
            className="mt-2 rounded bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink"
          >
            Retry
          </button>
        </div>
      )}

      {!isLoading && !error && items && items.length === 0 && (
        <div className="rounded-xl border border-border bg-surface-elevated p-8 text-center text-sm text-ink-muted">
          You do not own any components yet.{' '}
          <Link to="/" className="font-medium text-ink underline">
            Browse drops
          </Link>
        </div>
      )}

      {!isLoading && !error && items && items.length > 0 && (
        <ul className="space-y-3">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex flex-col gap-3 rounded-xl border border-border bg-surface-elevated p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <Link
                  to={`/components/${item.id}`}
                  className="text-base font-semibold text-ink hover:underline"
                >
                  {item.title}
                </Link>
                <div className="mt-1 flex flex-wrap gap-3 font-mono text-xs text-ink-muted">
                  <span>{item.category}</span>
                  <span>v{item.version}</span>
                  <span>{item.downloadCount} downloads</span>
                </div>
              </div>

              <button
                type="button"
                disabled={downloadingId !== null}
                onClick={() => void handleDownload(item.id, item.title)}
                className="rounded-md bg-accent px-4 py-2 text-xs font-medium text-accent-ink hover:bg-accent-hover disabled:opacity-50"
              >
                {downloadingId === item.id ? 'Downloading…' : 'Download zip'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
