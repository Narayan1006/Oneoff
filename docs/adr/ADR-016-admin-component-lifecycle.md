# ADR-016: Admin Component Lifecycle (Edit, File Replacement, Delete & Audit Trail)

## Context
The admin console previously supported only initial upload (`POST /api/admin/components`), scheduling (`PUT /api/admin/components/{id}/schedule`, `GET /api/admin/schedule`, `POST /api/admin/schedule/auto-assign`), and delivery lookup (`GET /api/admin/deliveries/lookup`). Curators could not fix a typo after upload, swap a preview/source archive on an upcoming drop, delete an accidental upload, or inspect an audit trail of admin mutations.

## Decisions
1. **Locking & Immutability Rules**
   - Consistent with `ADR-003` lock order (`users -> components -> claims`), all admin component mutations (`PATCH`, `PUT .../files`, `DELETE`) acquire a `PESSIMISTIC_WRITE` lock on the `components` row (`findByIdForUpdate`) before checking state or claim history.
   - `ACQUIRED` components remain strictly read-only and terminal (`409 StateConflictException`).
   - Any component with existing claim history (`claimRepository.existsByComponentId(id)`), or currently `HELD`, cannot be edited, have files replaced, or be deleted (`409 StateConflictException`).

2. **Metadata Edit (`PATCH /api/admin/components/{id}`)**
   - Allowed for `UPCOMING` and `AVAILABLE` components with zero claim history.
   - Updates `title`, `description`, `tags`, and `category` using the exact same bean validation constraints as `UploadMetadataRequest`.

3. **File Replacement (`PUT /api/admin/components/{id}/files`)**
   - Allowed **only** for `UPCOMING` components (effective status at `clock.instant()`) with zero claim history.
   - Accepts multipart parts `zip` (optional) and `image` (optional), requiring at least one file (`400 INVALID_UPLOAD` if both omitted/empty).
   - Reruns `ZipValidator` (and recomputes `source_sha256`) and/or `ImagePreviewProcessor` (regenerating the watermarked public JPEG preview).
   - Saves new storage files before updating the DB row and deletes superseded private/public files only after persistence succeeds (via `TransactionSynchronization.afterCommit`) so a rollback never leaves broken storage references, while failed writes clean up newly written temp files.

4. **Deletion (`DELETE /api/admin/components/{id}`)**
   - Allowed for `UPCOMING` and `AVAILABLE` components only when `claimRepository.existsByComponentId(id)` is `false`; otherwise returns `409`.
   - Deletes private source zip, private original screenshot, and public processed preview from `StorageService` after commit, removes the `components` row, and preserves an immutable audit row.

5. **Admin Audit Trail (`V6__admin_audit_events.sql`)**
   - Introduces `admin_audit_events(id, actor_user_id, actor_username, action, component_id, component_title, details, created_at)` without a foreign-key cascade to `components`, so audit rows survive `DELETE /api/admin/components/{id}`.
   - Records an audit row for `UPLOAD`, `EDIT_METADATA`, `REPLACE_FILES`, `SCHEDULE`, `AUTO_ASSIGN`, and `DELETE`.

6. **Conservative Storage Reconciliation Sweep (`StorageReconciliationService`)**
   - A crash between DB commit and `afterCommit` file deletion can leave orphan files in the private or public storage roots.
   - `StorageReconciliationScheduler` runs periodically (`oneoff.storage.reconcile-interval-ms`, default `3600000` ms) and deletes only regular files in `privateRoot` (excluding `deliveries/`) and `publicPreviewRoot` that are **both** unreferenced by any `components` row **and** older than the grace period (`oneoff.storage.reconcile-grace-minutes`, default `60` minutes). Delivery files, referenced files, and fresh files are never touched.

## Status
Accepted.
