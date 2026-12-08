import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, apiClient, type ApiClient } from '../api/client';
import { mapApiError } from '../api/errors';
import { formatIstAndLocal, istInputToUtcIso } from '../api/serverTime';
import type { ComponentCategory, ComponentSummary } from '../api/types';
import { NotAllowedView } from '../components/AdminRoute';
import { useToast } from '../components/toastContext';

const MAX_CLIENT_BYTES = 5 * 1024 * 1024;
const CATEGORIES: ComponentCategory[] = ['card', 'navbar', 'hero', 'form', 'footer', 'other'];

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

  function handleImageChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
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
        setImageFile(null);
        if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
        setPreviewObjectUrl(null);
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

  const normalizedTitle = title.trim().toLowerCase();
  const hasDuplicateTitle = normalizedTitle.length > 0 && existingTitles.includes(normalizedTitle);
  const convertedDropUtc = dropAtIst ? istInputToUtcIso(dropAtIst) : null;
  const convertedPreview = convertedDropUtc ? formatIstAndLocal(convertedDropUtc) : null;

  if (forbidden) {
    return <NotAllowedView />;
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6 pt-10">
      <div className="flex items-center justify-between border-b border-ink pb-6">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">
            Curator tools
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Upload Component</h1>
        </div>
        <Link to="/admin" className="text-sm font-medium text-ink-muted hover:text-ink">
          ← Admin console
        </Link>
      </div>

      {errorMsg && (
        <div
          ref={errorRef}
          tabIndex={-1}
          role="alert"
          className="rounded-xl border border-danger/20 bg-danger-bg p-4 text-sm text-danger outline-none"
        >
          {errorMsg}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-xl border border-ink bg-surface-elevated p-6"
        noValidate
      >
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
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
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

        <div>
          <label htmlFor="up-zip" className="block text-sm font-medium text-ink">
            Source Archive (.zip, max 5 MB)
          </label>
          <input
            ref={zipInputRef}
            id="up-zip"
            type="file"
            accept=".zip,application/zip"
            onChange={(e) => setZipFile(e.target.files?.[0] ?? null)}
            className="mt-1 block w-full text-sm text-ink-muted"
          />
        </div>

        <div>
          <label htmlFor="up-image" className="block text-sm font-medium text-ink">
            Screenshot (.png or .jpg, max 5 MB)
          </label>
          <input
            ref={imageInputRef}
            id="up-image"
            type="file"
            accept="image/png,image/jpeg,.png,.jpg,.jpeg"
            onChange={handleImageChange}
            className="mt-1 block w-full text-sm text-ink-muted"
          />
          {previewObjectUrl && (
            <div className="mt-3 aspect-[4/3] w-48 overflow-hidden rounded-lg border border-border">
              <img src={previewObjectUrl} alt="Selected screenshot preview" className="h-full w-full object-cover" />
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <button
            type="submit"
            disabled={submitting}
            className="flex-1 rounded-full bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50"
          >
            {submitting ? 'Uploading…' : 'Upload component'}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void submitUpload(true)}
            className="rounded-full border border-control-border bg-surface-elevated px-4 py-2.5 text-sm font-medium text-ink hover:bg-accent-tint disabled:opacity-50"
          >
            Save and add another
          </button>
        </div>
      </form>

      {created && (
        <section
          aria-label="Created component"
          className="rounded-xl border border-success/20 bg-success-bg p-6 space-y-3"
        >
          <p className="text-sm font-semibold text-success">Component uploaded ({created.status})</p>
          <p className="text-base font-semibold text-ink">{created.title}</p>
          <div className="aspect-[4/3] w-64 overflow-hidden rounded-lg border border-border bg-surface">
            <img
              src={client.getPreviewUrl(created.previewUrl)}
              alt={`${created.title} processed preview`}
              className="h-full w-full object-cover"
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
