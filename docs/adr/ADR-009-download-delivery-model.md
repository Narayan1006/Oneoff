# ADR-009: Authenticated Streaming Download Delivery

## Context
Only the verified owner of an `ACQUIRED` component (with a `CONFIRMED` claim) may list their acquired components and download the personalized source zip. Non-owners (including other `MEMBER`s, non-owner `ADMIN`s, and `HELD`-only users) must receive `404` so ownership is not leaked, and anonymous callers receive `401`.

## Decision
Serve owned listings via `GET /api/me/components` and source archives via **authenticated streaming (`GET /api/me/components/{id}/download`)** through Spring Boot (`StreamingResponseBody` directly from disk, never `readAllBytes()`):

1. **Generate-Once Idempotent Delivery Outside DB Locks (`deliveries` table)**:
   - On the first download for a `CONFIRMED` claim, `DeliveryService` verifies ownership in a short read transaction, then **outside any DB transaction or row lock** re-validates the source zip against `ZipValidator` caps, writes the personalized zip to a temporary file in `privateRoot/deliveries/`, computes its SHA-256, and moves it to `deliveries/<uuid>.zip` (`StorageService.resolveDeliverySafe` also supports legacy `<uuid>.zip` keys in `privateRoot` for backward compatibility).
   - It then opens a short transaction to insert into `deliveries` (`id, claim_id UNIQUE, file_path, sha256, current_version, license_id UNIQUE, created_at`). If a concurrent first-download request wins the `claim_id UNIQUE` race (`DataIntegrityViolationException`), the loser deletes its unused zip file and returns the winner's `Delivery`.
   - **Tradeoff vs. holding `claims` `FOR UPDATE` during zip build**: Building the zip outside the lock avoids holding HikariCP connections and Postgres row locks across disk I/O and zip compression, preventing connection-pool exhaustion under concurrent first downloads at the cost of occasional redundant work on a same-claim first-download race.
   - **Crash Orphan Recovery**: If the JVM dies after writing `deliveries/<uuid>.zip` (or `.zip.tmp`) before `deliveries` commits, that unreferenced file remains on disk. `DeliveryOrphanCleanupScheduler` scans **only** `privateRoot/deliveries/` (never `privateRoot`, where source zips and original screenshots live) and periodically deletes unreferenced `.zip`/`.zip.tmp` files older than `oneoff.delivery.orphan-cleanup-age-seconds` (default 3600s).
2. **Personalization & `LICENSE.txt` Product Statement**:
   - Prepend a license header comment (`componentId`, `licenseId`, `ownerHandle`, `issued` date) to UTF-8 `.jsx`, `.js`, `.css` (`/* ... */`, valid before `"use client";`), `.md` (`<!-- ... -->`), and `.txt` files, preserving original line endings (`\r\n` vs `\n`).
   - Leave `.json` files byte-for-byte untouched; skip non-UTF-8 files with a logged warning; preserve `README.md`.
   - Add `LICENSE.txt` phrased as a **product promise** (delivered to one licensee only; permitted use in the licensee's own projects; no resale or redistribution as a component library). This is a **product statement, not legal advice**, and does not claim copyright ownership of AI-generated content.
3. **Response Headers & `DispatcherType.ASYNC` Safety**:
   - `Content-Type: application/zip`, `Content-Length`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, and `Content-Disposition: attachment; filename="<sanitized-slug>.zip"` (`[a-z0-9-]`).
   - Per-user download rate limit (`429` + `Retry-After`).
   - `SecurityConfig` permits `DispatcherType.ASYNC` because `StreamingResponseBody` executes on an internal container `ASYNC` dispatch *after* the original `DispatcherType.REQUEST` dispatch has already completed JWT authentication and ownership authorization. What this does **not** cover: external client requests are always `DispatcherType.REQUEST` (never `ASYNC`), and if a controller were ever misconfigured to async-dispatch without authorizing on `REQUEST`, `ASYNC` would not re-run authorization.
4. **Audit & Leak Traceability**:
   - Every download writes a row to `downloads(id, user_id, delivery_id, version, ip_address, user_agent, downloaded_at)` using the same trusted-proxy `ClientIpResolver` as auth endpoints, with `user_agent` truncated to 256 chars.
   - `GET /api/admin/deliveries/lookup?licenseId=...` or `?sha256=...` (`ROLE_ADMIN` only, `403` for members) returns delivery and owner metadata (never internal `filePath` or zip contents).

## Honest Limitation
Personalized headers, `LICENSE.txt`, and SHA-256 tracking provide **leak traceability** if a zip is redistributed, not DRM. Once a legitimate owner downloads the source zip, no technical control can prevent them from copying or sharing the files.

## Alternatives
1. **Holding `claims` `FOR UPDATE` during zip build** — avoids duplicate zip work on a same-claim race, but holds DB connections and row locks during disk I/O + compression, risking HikariCP pool exhaustion under concurrent first downloads.
2. **Short-Lived Signed URLs (S3/MinIO Presigned URLs)** — offloads bandwidth to object storage, but requires S3/MinIO infrastructure in v1, allows a signed URL to be shared for its TTL window, and does not natively log completed downloads in Postgres without webhooks.
3. **Static Protected Nginx Path (`X-Accel-Redirect`)** — couples app logic to reverse-proxy config and complicates local Docker/CI testing.

## Consequences
- **Positive**: Single source of truth for auth, ownership (`404`), idempotent generation without holding DB locks during I/O, rate limiting (`429`), and audit logging (`downloads` table); works identically in local Docker and CI with local/volume private storage.
- **Negative**: Spring Boot JVM threads/streams handle file transfer (fine for small React component zips capped at 5 MB compressed/uncompressed).
