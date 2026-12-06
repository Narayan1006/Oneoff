# ADR-012: Private vs. Public Storage Roots and Server-Generated UUID Names

## Context
Admin uploads include private assets (source zip and original screenshot) and public assets (watermarked JPEG preview). Using user-supplied filenames or a single storage directory risks path traversal, filename collisions, and accidental exposure of private source code.

## Decision
Separate storage into **two environment-configured roots** (`STORAGE_PRIVATE_ROOT` and `STORAGE_PUBLIC_PREVIEW_ROOT`). All stored filenames are **server-generated UUIDs** (user-supplied filenames are never used in paths), and `StorageService.resolveSafe(...)` normalizes every path and verifies it stays inside its root. Public endpoints only ever read from `publicPreviewRoot`.

## Alternatives
1. **Single Storage Directory with Filename Prefixes** — one misconfigured static handler or path-traversal bug could expose private source zips.
2. **S3 / MinIO Object Storage in v1** — adds another stateful container and credentials in local Docker/CI for small component files.

## Numeric Upload Caps (Configurable via `application.yml`)
- **Multipart**: `max-file-size = 10 MB`, `max-request-size = 15 MB`.
- **Zip**: `max-compressed-bytes = 5 MB`, `max-entries = 50`, `max-entry-bytes = 1 MB`, `max-total-bytes = 5 MB`, `max-compression-ratio = 50.0x` (counted on actual read bytes).
- **Image**: `max-bytes = 5 MB`, `max-width = 4096 px`, `max-height = 4096 px`, `max-pixels = 16,777,216`, `preview-max-width = 800 px`, `jpeg-quality = 0.75`.

## Consequences
- **Positive**: Physical directory isolation between private and public files, zero filename-collision or traversal risk, and simple local Docker volume persistence.
- **Negative**: Multi-instance horizontal scaling later will require replacing `StorageService` with shared object storage (S3/MinIO).

## Interview Defense
We isolate private source zips and original images from public watermarked previews using two separate storage roots so no public endpoint can ever resolve a private file. Every stored file uses a server-generated UUID rather than the uploader's filename, and every path is normalized and checked with `startsWith(root)` to block traversal. Because storage sits behind `StorageService`, we can swap local volumes for S3 or MinIO in production without changing controllers or services.
