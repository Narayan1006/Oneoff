# ADR-009: Authenticated Streaming Download Delivery

## Context
Only the verified owner of an `ACQUIRED` component (with a `CONFIRMED` claim) may list their acquired components and download the personalized source zip. Non-owners (including other `MEMBER`s, non-owner `ADMIN`s, and `HELD`-only users) must receive `404` so ownership is not leaked, and anonymous callers receive `401`.

## Decision
Serve owned listings via `GET /api/me/components` and source archives via **authenticated streaming (`GET /api/me/components/{id}/download`)** through Spring Boot (`StreamingResponseBody` directly from disk, never `readAllBytes()`):

1. **Generate-Once Idempotent Delivery (`deliveries` table)**:
   - On the first download for a `CONFIRMED` claim, `DeliveryService` locks the `claims` row (`SELECT ... FOR UPDATE`), re-checks `deliveries` by `claim_id` (unique constraint `uq_deliveries_claim_id`), re-validates the source zip against `ZipValidator` caps, writes a personalized zip to a temporary file in `privateRoot`, computes its SHA-256, atomically moves it to `<uuid>.zip`, and inserts the `deliveries` row (`id, claim_id UNIQUE, file_path, sha256, current_version, license_id UNIQUE, created_at`).
   - Subsequent downloads and concurrent first-download races reuse the exact same `deliveries` row and file on disk.
2. **Personalization & `LICENSE.txt`**:
   - Prepend a license header comment (`componentId`, `licenseId`, `ownerHandle`, `issued` date) to UTF-8 `.jsx`, `.js`, `.css` (`/* ... */`, valid before `"use client";`), `.md` (`<!-- ... -->`), and `.txt` files, preserving original line endings (`\r\n` vs `\n`).
   - Leave `.json` files byte-for-byte untouched; skip non-UTF-8 files with a logged warning; preserve `README.md`; add `LICENSE.txt` containing a product-level attribution and traceability statement (explicitly disclaiming that it is a product statement rather than third-party copyright transfer).
3. **Response Headers & Rate Limiting**:
   - `Content-Type: application/zip`, `Content-Length`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, and `Content-Disposition: attachment; filename="<sanitized-slug>.zip"` (`[a-z0-9-]`).
   - Per-user download rate limit (`429` + `Retry-After`).
4. **Audit & Leak Traceability**:
   - Every download writes a row to `downloads(id, user_id, delivery_id, version, ip_address, user_agent, downloaded_at)` using the same trusted-proxy `ClientIpResolver` as auth endpoints, with `user_agent` truncated to 256 chars.
   - `GET /api/admin/deliveries/lookup?licenseId=...` or `?sha256=...` (`ROLE_ADMIN` only, `403` for members) returns delivery and owner metadata (never internal `filePath` or zip contents).

## Honest Limitation
Personalized headers, `LICENSE.txt`, and SHA-256 tracking provide **leak traceability** if a zip is redistributed, not DRM. Once a legitimate owner downloads the source zip, no technical control can prevent them from copying or sharing the files.

## Alternatives
1. **Short-Lived Signed URLs (S3/MinIO Presigned URLs)** — offloads bandwidth to object storage, but requires S3/MinIO infrastructure in v1, allows a signed URL to be shared for its TTL window, and does not natively log completed downloads in Postgres without webhooks.
2. **Static Protected Nginx Path (`X-Accel-Redirect`)** — couples app logic to reverse-proxy config and complicates local Docker/CI testing.

## Consequences
- **Positive**: Single source of truth for auth, ownership (`404`), idempotent generation, rate limiting (`429`), and audit logging (`downloads` table); works identically in local Docker and CI with local/volume private storage.
- **Negative**: Spring Boot JVM threads/streams handle file transfer (fine for small React component zips capped at 5 MB compressed/uncompressed).

## Interview Defense
For small React component zips (capped at 5 MB), authenticated streaming through Spring Boot is simpler and safer than signed URLs. Every download goes through JWT auth, an `ACQUIRED` + `CONFIRMED` ownership check (returning `404` to non-owners), per-user rate limiting, and an audit insert into `downloads`. On the first download, we lock the `claims` row `FOR UPDATE`, generate the personalized zip once to `privateRoot` with a `claim_id UNIQUE` constraint, and stream it from disk with `StreamingResponseBody` so parallel first downloads never produce duplicate files or corrupted archives.
