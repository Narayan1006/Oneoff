import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { apiClient, type ApiClient } from '../api/client';
import { mapApiError } from '../api/errors';
import { formatIstAndLocal } from '../api/serverTime';
import type { ComponentCategory, ComponentSummary } from '../api/types';
import { AdminPreviewImage } from '../components/AdminPreviewImage';
import { AdminTabs } from '../components/AdminTabs';
import { OutageRetryState } from '../components/OutageRetryState';
import { useToast } from '../components/toastContext';
import { useAbortableQuery } from '../hooks/useAbortableQuery';

const CATEGORIES: ComponentCategory[] = ['navbar', 'footer', 'hero', 'card', 'form', 'other'];

interface AdminGalleryPageProps {
  client?: ApiClient;
}

export function AdminGalleryPage({ client = apiClient }: AdminGalleryPageProps) {
  const { data, isLoading, error, retry } = useAbortableQuery(
    (signal) => client.listComponents({ size: 50, signal }),
    [client],
  );
  const { showToast } = useToast();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editCategory, setEditCategory] = useState<ComponentCategory>('card');
  const [editTags, setEditTags] = useState('');

  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [replaceZip, setReplaceZip] = useState<File | null>(null);
  const [replaceImage, setReplaceImage] = useState<File | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const items = data?.content ?? [];

  function startEdit(item: ComponentSummary) {
    setReplacingId(null);
    setConfirmDeleteId(null);
    setActionError(null);
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditDesc(item.description ?? '');
    setEditCategory(item.category);
    setEditTags((item.tags ?? []).join(', '));
  }

  function startReplace(item: ComponentSummary) {
    setEditingId(null);
    setConfirmDeleteId(null);
    setActionError(null);
    setReplacingId(item.id);
    setReplaceZip(null);
    setReplaceImage(null);
  }

  async function handleSaveEdit(e: FormEvent, id: string) {
    e.preventDefault();
    if (busyId) return;
    setActionError(null);
    if (!editTitle.trim() || !editDesc.trim()) {
      setActionError('Title and description are required.');
      return;
    }
    setBusyId(id);
    try {
      const tags = editTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 20);
      await client.editComponentMetadata(id, {
        title: editTitle.trim(),
        description: editDesc.trim(),
        tags,
        category: editCategory,
      });
      setEditingId(null);
      showToast({ kind: 'success', message: 'Updated component metadata.' });
      retry();
    } catch (err) {
      const msg = mapApiError(err).message;
      setActionError(msg);
      showToast({ kind: 'error', message: msg });
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveReplace(e: FormEvent, id: string) {
    e.preventDefault();
    if (busyId) return;
    setActionError(null);
    if (!replaceZip && !replaceImage) {
      setActionError('Select a replacement .zip archive and/or screenshot image.');
      return;
    }
    setBusyId(id);
    try {
      await client.replaceComponentFiles(id, replaceZip, replaceImage);
      setReplacingId(null);
      setReplaceZip(null);
      setReplaceImage(null);
      showToast({ kind: 'success', message: 'Replaced component files.' });
      retry();
    } catch (err) {
      const msg = mapApiError(err).message;
      setActionError(msg);
      showToast({ kind: 'error', message: msg });
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmDelete(id: string) {
    if (busyId) return;
    setActionError(null);
    setBusyId(id);
    try {
      await client.deleteComponent(id);
      setConfirmDeleteId(null);
      showToast({ kind: 'success', message: 'Deleted component.' });
      retry();
    } catch (err) {
      const msg = mapApiError(err).message;
      setActionError(msg);
      showToast({ kind: 'error', message: msg });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 pt-10">
      <div className="flex flex-col gap-4 border-b border-ink pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">
            Curator tools
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Component desk</h1>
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
            className="rounded-full border border-control-border bg-surface-elevated px-4 py-2 text-xs font-medium text-ink hover:bg-accent-tint"
          >
            Drop schedule
          </Link>
        </div>
      </div>

      <AdminTabs />

      {actionError && (
        <div role="alert" className="rounded-xl border border-danger/30 bg-danger-bg p-4 text-sm text-danger">
          {actionError}
        </div>
      )}

      {isLoading && <p className="text-sm text-ink-muted">Loading component gallery…</p>}

      {!isLoading && Boolean(error) && (
        <OutageRetryState message="Unable to load components." onRetry={retry} />
      )}

      {!isLoading && !error && (
        <div className="space-y-3">
          {items.map((item) => {
            const times = formatIstAndLocal(item.dropAt);
            const canEditOrDelete = item.status === 'UPCOMING' || item.status === 'AVAILABLE';
            const canReplaceFiles = item.status === 'UPCOMING';

            return (
              <article
                key={item.id}
                className="space-y-4 rounded-xl border border-ink bg-surface-elevated p-4"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3">
                    <div className="aspect-[4/3] w-20 shrink-0 overflow-hidden rounded-lg border border-border bg-surface">
                      <AdminPreviewImage
                        client={client}
                        componentId={item.id}
                        alt={`${item.title} admin preview`}
                      />
                    </div>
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
                          : item.status === 'HELD'
                            ? 'Held by a member (read-only)'
                            : `Drop: ${times.ist} (${times.local} local)`}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canEditOrDelete && (
                      <button
                        type="button"
                        onClick={() => startEdit(item)}
                        className="rounded-full border border-control-border bg-surface px-3.5 py-1.5 text-xs font-medium text-ink hover:bg-accent-tint"
                      >
                        Edit
                      </button>
                    )}
                    {canReplaceFiles && (
                      <button
                        type="button"
                        onClick={() => startReplace(item)}
                        className="rounded-full border border-control-border bg-surface px-3.5 py-1.5 text-xs font-medium text-ink hover:bg-accent-tint"
                      >
                        Replace files
                      </button>
                    )}
                    {item.status === 'UPCOMING' && (
                      <Link
                        to="/admin/schedule"
                        className="shrink-0 rounded-full border border-control-border bg-surface-elevated px-3.5 py-1.5 text-xs font-medium text-ink hover:bg-accent-tint"
                      >
                        Manage schedule
                      </Link>
                    )}
                    {canEditOrDelete && confirmDeleteId !== item.id && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(null);
                          setReplacingId(null);
                          setConfirmDeleteId(item.id);
                        }}
                        className="rounded-full border border-danger/40 px-3.5 py-1.5 text-xs font-medium text-danger hover:bg-danger-bg"
                      >
                        Delete
                      </button>
                    )}
                    {confirmDeleteId === item.id && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => void handleConfirmDelete(item.id)}
                          className="rounded-full bg-danger px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                        >
                          {busyId === item.id ? 'Deleting…' : 'Confirm delete'}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-full border border-control-border px-3 py-1.5 text-xs font-medium text-ink"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {editingId === item.id && (
                  <form
                    onSubmit={(e) => void handleSaveEdit(e, item.id)}
                    className="space-y-3 border-t border-border pt-4"
                    aria-label={`Edit ${item.title}`}
                  >
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor={`edit-title-${item.id}`} className="block text-xs font-medium text-ink">
                          Title
                        </label>
                        <input
                          id={`edit-title-${item.id}`}
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-control-border bg-surface px-3 py-1.5 text-sm text-ink"
                        />
                      </div>
                      <div>
                        <label htmlFor={`edit-cat-${item.id}`} className="block text-xs font-medium text-ink">
                          Category
                        </label>
                        <select
                          id={`edit-cat-${item.id}`}
                          value={editCategory}
                          onChange={(e) => setEditCategory(e.target.value as ComponentCategory)}
                          className="mt-1 w-full rounded-lg border border-control-border bg-surface px-3 py-1.5 text-sm text-ink"
                        >
                          {CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label htmlFor={`edit-desc-${item.id}`} className="block text-xs font-medium text-ink">
                        Description
                      </label>
                      <textarea
                        id={`edit-desc-${item.id}`}
                        rows={2}
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-control-border bg-surface px-3 py-1.5 text-sm text-ink"
                      />
                    </div>
                    <div>
                      <label htmlFor={`edit-tags-${item.id}`} className="block text-xs font-medium text-ink">
                        Tags (comma-separated)
                      </label>
                      <input
                        id={`edit-tags-${item.id}`}
                        type="text"
                        value={editTags}
                        onChange={(e) => setEditTags(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-control-border bg-surface px-3 py-1.5 text-sm text-ink"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={busyId === item.id}
                        className="rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50"
                      >
                        {busyId === item.id ? 'Saving…' : 'Save changes'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-full border border-control-border px-4 py-1.5 text-xs font-medium text-ink"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                {replacingId === item.id && (
                  <form
                    onSubmit={(e) => void handleSaveReplace(e, item.id)}
                    className="space-y-3 border-t border-border pt-4"
                    aria-label={`Replace files for ${item.title}`}
                  >
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor={`rep-zip-${item.id}`} className="block text-xs font-medium text-ink">
                          Replacement Source (.zip, optional)
                        </label>
                        <input
                          id={`rep-zip-${item.id}`}
                          type="file"
                          accept=".zip,application/zip"
                          onChange={(e) => setReplaceZip(e.target.files?.[0] ?? null)}
                          className="mt-1 block w-full text-xs text-ink-muted"
                        />
                      </div>
                      <div>
                        <label htmlFor={`rep-img-${item.id}`} className="block text-xs font-medium text-ink">
                          Replacement Screenshot (.png or .jpg, optional)
                        </label>
                        <input
                          id={`rep-img-${item.id}`}
                          type="file"
                          accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                          onChange={(e) => setReplaceImage(e.target.files?.[0] ?? null)}
                          className="mt-1 block w-full text-xs text-ink-muted"
                        />
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={busyId === item.id}
                        className="rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50"
                      >
                        {busyId === item.id ? 'Uploading…' : 'Replace files'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setReplacingId(null)}
                        className="rounded-full border border-control-border px-4 py-1.5 text-xs font-medium text-ink"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
