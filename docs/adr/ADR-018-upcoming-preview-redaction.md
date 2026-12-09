# ADR-018: Hide UPCOMING Previews & Metadata Until Exact Drop Time

## Status
Accepted

## Context
Previously, `UPCOMING` components exposed `previewUrl`, `description`, `tags`, and `/api/components/{id}/preview` before `dropAt`. Any anonymous caller could inspect upcoming component previews and details ahead of the scheduled drop.

## Decision
1. **Non-admin API redaction**:
   - While a component's effective status (`component.effectiveStatus(clock.instant())`) is `UPCOMING`, non-admin responses from `GET /api/components` and `GET /api/components/{id}` omit `previewUrl`, `description`, and `tags` (retaining `id`, `title`, `category`, `status`, `dropAt`, `countdownSeconds`, `createdAt`).
   - `GET /api/components/{id}/preview` returns `404 Not Found` (`NOT_FOUND` in standard error format) for non-admins while effective status is `UPCOMING`, with `Cache-Control: no-store`.
   - At the exact `dropAt` instant (`!clock.instant().isBefore(dropAt)`), `effectiveStatus` transitions immediately to `AVAILABLE` and the metadata and `/api/components/{id}/preview` become accessible without waiting for any background job.
2. **Admin access via authenticated preview endpoint**:
   - `GET /api/admin/components/{id}/preview` (`@PreAuthorize("hasRole('ADMIN')")`, `Cache-Control: no-store`) allows admins to inspect previews for `UPCOMING` components in `/admin` and `/admin/upload`.
   - Because browser `<img>` tags cannot send `Authorization: Bearer ...` headers, the frontend loads admin previews via `ApiClient.requestRaw` + `URL.createObjectURL(blob)` (revoked on cleanup).
3. **Frontend UI**:
   - `DropFeedPage` always renders `Dropping soon` as numbered rows (title, category, countdown, local drop time) with no preview images (`SHOW_UPCOMING_PREVIEWS` dual code path removed).
   - `ComponentDetailPage` for `UPCOMING` renders the countdown and `"The preview appears when the drop goes live."` with no image and no Hold button, refetching from the server when the countdown reaches zero.
