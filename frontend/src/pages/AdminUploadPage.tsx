import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, apiClient, type ApiClient } from '../api/client';
import { mapApiError } from '../api/errors';
import { formatIstAndLocal, istInputToUtcIso } from '../api/serverTime';
import type { ComponentCategory, ComponentSummary } from '../api/types';
import { NotAllowedView } from '../components/AdminRoute';
import { AdminPreviewImage } from '../components/AdminPreviewImage';
import { AdminTabs } from '../components/AdminTabs';
import { useToast } from '../components/toastContext';

const MAX_CLIENT_BYTES = 5 * 1024 * 1024;
const CATEGORIES: ComponentCategory[] = ['card', 'navbar', 'hero', 'form', 'footer', 'other'];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface AdminUploadPageProps {
  client?: ApiClient;
}

export function AdminUploadPage({ client = apiClient }: AdminUploadPageProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ComponentCategory>('card');
  const [tagsRaw, setTagsRaw] = useState('');
  const [dropAtIst, setDropAtIst] = useState('');
  const [zipFile, setZipFile] = useState<File | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewObjectUrl, setPreviewObjectUrl] = useState<string | null>(null);
  const [zipDragging, setZipDragging] = useState(false);
  const [imgDragging, setImgDragging] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [created, setCreated] = useState<ComponentSummary | null>(null);
  const [existingTitles, setExistingTitles] = useState<string[]>([]);
  const { showToast } = useToast();

  const errorRef = useRef<HTMLDivElement | null>(null);
  const zipInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const ctrl = new AbortController();
    client
      .listComponents({ size: 50, signal: ctrl.signal })
      .then((page) => {
        if (mountedRef.current && Array.isArray(page?.content)) {
          setExistingTitles(page.content.map((c) => c.title.trim().toLowerCase()));
        }
      })
      .catch(() => {});
    return () => {
      mountedRef.current = false;
      ctrl.abort();
      abortRef.current?.abort();
    };
  }, [client]);

  useEffect(() => {
    return () => {
      if (previewObjectUrl) {
        URL.revokeObjectURL(previewObjectUrl);
      }
    };
  }, [previewObjectUrl]);

  useEffect(() => {
    if (errorMsg && errorRef.current) {
      errorRef.current.focus();
    }
  }, [errorMsg]);

  function selectImageFile(file: File | null) {
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
    }
    setImageFile(file);
    if (file) {
      setPreviewObjectUrl(URL.createObjectURL(file));
    } else {
      setPreviewObjectUrl(null);
    }
  }

  function handleImageChange(e: ChangeEvent<HTMLInputElement>) {
    selectImageFile(e.target.files?.[0] ?? null);
  }

  function handleZipDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setZipDragging(false);
    const file = e.dataTransfer.files?.[0] ?? null;
    if (file) setZipFile(file);
  }

  function handleImageDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setImgDragging(false);
    const file = e.dataTransfer.files?.[0] ?? null;
    if (file) selectImageFile(file);
  }

  async function submitUpload(addAnother: boolean) {
    if (submitting) return;
    setErrorMsg(null);
    setCreated(null);

    if (!title.trim() || !description.trim()) {
      setErrorMsg('Title and description are required.');
      return;
    }
    if (!zipFile || !zipFile.name.toLowerCase().endsWith('.zip')) {
      setErrorMsg('Please select a .zip source archive.');
      return;
    }
    if (zipFile.size > MAX_CLIENT_BYTES) {
      setErrorMsg('Source zip exceeds the 5 MB upload limit.');
      return;
    }
    if (!imageFile || !/\.(png|jpe?g)$/i.test(imageFile.name)) {
      setErrorMsg('Please select a .png or .jpg screenshot.');
      return;
    }
    if (imageFile.size > MAX_CLIENT_BYTES) {
      setErrorMsg('Screenshot exceeds the 5 MB upload limit.');
      return;
    }

    const dropAtUtc = dropAtIst ? istInputToUtcIso(dropAtIst) : null;
    if (dropAtIst && !dropAtUtc) {
      setErrorMsg('Invalid IST drop date/time.');
      return;
    }

    const tags = tagsRaw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 20);

    setSubmitting(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const result = await client.uploadComponent(
        {
          title: title.trim(),
          description: description.trim(),
          tags,
          category,
          dropAt: dropAtUtc,
        },
        zipFile,
        imageFile,
        controller.signal,
      );
      if (!mountedRef.current) return;
      setCreated(result);
      setExistingTitles((prev) => [...prev, result.title.trim().toLowerCase()]);
      showToast({ kind: 'success', message: `Uploaded "${result.title}".` });
      if (addAnother) {
        setTitle('');
        setDescription('');
        setTagsRaw('');
        setDropAtIst('');
        setZipFile(null);
        selectImageFile(null);
        if (zipInputRef.current) zipInputRef.current.value = '';
        if (imageInputRef.current) imageInputRef.current.value = '';
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (!mountedRef.current) return;
      if (err instanceof ApiError && err.status === 403) {
        setForbidden(true);
        return;
      }
      const msg = mapApiError(err).message;
      setErrorMsg(msg);
      showToast({ kind: 'error', message: msg });
    } finally {
      if (mountedRef.current) setSubmitting(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void submitUpload(false);
  }

  if (forbidden) {
    return <NotAllowedView />;
  }

  const normalizedTitle = title.trim().toLowerCase();
  const hasDuplicateTitle = normalizedTitle.length > 0 && existingTitles.includes(normalizedTitle);
  const convertedDropUtc = dropAtIst ? istInputToUtcIso(dropAtIst) : null;
  const convertedPreview = convertedDropUtc ? formatIstAndLocal(convertedDropUtc) : null;
  const primaryActionLabel = submitting
    ? 'Uploading…'
    : dropAtIst
      ? 'Upload and schedule'
      : 'Upload as draft';

  return (
    <div className="mx-auto max-w-5xl space-y-6 pt-10">
      <div className="flex flex-col gap-3 border-b border-ink pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">
            OneOff operations / Admin
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-[-0.02em] text-ink">Component desk</h1>
        </div>
        <div className="flex items-center gap-4">
          <span className="font-mono text-xs uppercase tracking-[0.12em] text-ink-muted">
            Times managed in IST
          </span>
          <Link to="/admin" className="text-sm font-medium text-ink-muted hover:text-ink">
            ← Admin console
          </Link>
        </div>
      </div>

      <AdminTabs />

      {errorMsg && (
        <div
          ref={errorRef}
          tabIndex={-1}
          role="alert"
          className="rounded-xl border border-danger/30 bg-danger-bg p-4 text-sm text-danger outline-none"
        >
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6" noValidate>
        <div className="grid gap-8 lg:grid-cols-2">
          <div className="space-y-4 rounded-xl border border-ink bg-surface-elevated p-6">
            <div>
              <label htmlFor="up-title" className="block text-sm font-medium text-ink">
                Title
              </label>
              <input
                id="up-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Command palette"
                className="mt-1 w-full rounded-lg border border-control-border bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted"
              />
              {hasDuplicateTitle && (
                <p role="status" className="mt-1.5 text-xs font-medium text-warning">
                  Warning: A component named &ldquo;{title.trim()}&rdquo; already exists in the gallery.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="up-desc" className="block text-sm font-medium text-ink">
                Description
              </label>
              <textarea
                id="up-desc"
                required
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe the component's purpose and notable layout choices."
                className="mt-1 w-full rounded-lg border border-control-border bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="up-category" className="block text-sm font-medium text-ink">
                  Category
                </label>
                <select
                  id="up-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ComponentCategory)}
                  className="mt-1 w-full rounded-lg border border-control-border bg-surface px-3 py-2 text-sm text-ink"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="up-tags" className="block text-sm font-medium text-ink">
                  Tags (comma-separated)
                </label>
                <input
                  id="up-tags"
                  type="text"
                  value={tagsRaw}
                  onChange={(e) => setTagsRaw(e.target.value)}
                  placeholder="tailwind, pricing, a11y"
                  className="mt-1 w-full rounded-lg border border-control-border bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted"
                />
              </div>
            </div>

            <div>
              <label htmlFor="up-drop-ist" className="block text-sm font-medium text-ink">
                Optional Drop Time (IST — Asia/Kolkata)
              </label>
              <input
                id="up-drop-ist"
                type="datetime-local"
                value={dropAtIst}
                onChange={(e) => setDropAtIst(e.target.value)}
                className="mt-1 w-full rounded-lg border border-control-border bg-surface px-3 py-2 text-sm text-ink"
              />
              {convertedPreview && (
                <p className="mt-1.5 font-mono text-xs text-ink-muted">
                  Local: {convertedPreview.local} · UTC: {convertedDropUtc}
                </p>
              )}
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setZipDragging(true);
              }}
              onDragLeave={() => setZipDragging(false)}
              onDrop={handleZipDrop}
              className={`rounded-xl border border-dashed p-5 text-center transition-colors ${
                zipDragging ? 'border-accent bg-accent-tint/50' : 'border-control-border bg-surface'
              }`}
            >
              <label htmlFor="up-zip" className="block cursor-pointer space-y-1">
                <span className="block font-mono text-xs font-semibold uppercase tracking-[0.1em] text-ink">
                  Source Archive (.zip, max 5 MB)
                </span>
                <span className="block text-xs text-ink-muted">
                  {zipFile
                    ? `Selected: ${zipFile.name} (${formatBytes(zipFile.size)})`
                    : 'Drop source zip or choose file'}
                </span>
              </label>
              <input
                ref={zipInputRef}
                id="up-zip"
                type="file"
                accept=".zip,application/zip"
                onChange={(e) => setZipFile(e.target.files?.[0] ?? null)}
                className="mt-3 block w-full text-xs text-ink-muted file:mr-3 file:rounded-full file:border file:border-control-border file:bg-surface-elevated file:px-3 file:py-1 file:text-xs file:font-medium file:text-ink"
              />
            </div>
          </div>

          <div className="flex flex-col justify-between gap-4 rounded-xl border border-ink bg-surface-elevated p-6">
            <div className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setImgDragging(true);
                }}
                onDragLeave={() => setImgDragging(false)}
                onDrop={handleImageDrop}
                className={`rounded-xl border border-dashed p-5 text-center transition-colors ${
                  imgDragging ? 'border-accent bg-accent-tint/50' : 'border-control-border bg-surface'
                }`}
              >
                <label htmlFor="up-image" className="block cursor-pointer space-y-1">
                  <span className="block font-mono text-xs font-semibold uppercase tracking-[0.1em] text-ink">
                    Screenshot (.png or .jpg, max 5 MB)
                  </span>
                  <span className="block text-xs text-ink-muted">
                    {imageFile
                      ? `Selected: ${imageFile.name} (${formatBytes(imageFile.size)})`
                      : 'Drop screenshot or choose 4:3 image'}
                  </span>
                </label>
                <input
                  ref={imageInputRef}
                  id="up-image"
                  type="file"
                  accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                  onChange={handleImageChange}
                  className="mt-3 block w-full text-xs text-ink-muted file:mr-3 file:rounded-full file:border file:border-control-border file:bg-surface-elevated file:px-3 file:py-1 file:text-xs file:font-medium file:text-ink"
                />
              </div>

              <div>
                <p className="mb-2 font-mono text-xs uppercase tracking-[0.12em] text-ink-muted">
                  Preview check
                </p>
                <div className="aspect-[4/3] w-full overflow-hidden rounded-xl border border-border bg-surface">
                  {previewObjectUrl ? (
                    <img
                      src={previewObjectUrl}
                      alt="Selected screenshot preview"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center px-6 text-center text-xs text-ink-muted">
                      Select a PNG or JPEG screenshot to inspect the 4:3 crop before upload.
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2.5 pt-2 sm:flex-row">
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50"
              >
                {primaryActionLabel}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitUpload(true)}
                className="rounded-full border border-control-border bg-surface px-4 py-2.5 text-sm font-medium text-ink hover:bg-accent-tint disabled:opacity-50"
              >
                Save and add another
              </button>
            </div>
          </div>
        </div>
      </form>

      {created && (
        <section
          aria-label="Created component"
          className="space-y-3 rounded-xl border border-success/30 bg-success-bg p-6"
        >
          <p className="text-sm font-semibold text-success">Component uploaded ({created.status})</p>
          <p className="text-base font-semibold text-ink">{created.title}</p>
          <div className="aspect-[4/3] w-64 overflow-hidden rounded-lg border border-border bg-surface">
            <AdminPreviewImage
              client={client}
              componentId={created.id}
              alt={`${created.title} processed preview`}
            />
          </div>
          <Link to={`/components/${created.id}`} className="inline-block text-xs font-medium text-ink underline">
            View public component page
          </Link>
        </section>
      )}
    </div>
  );
}
