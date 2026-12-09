# OneOff Admin Publishing Guide

This guide covers the daily publishing workflow for curators using `/admin`, `/admin/upload`, and `/admin/schedule`.

## 1. Daily Publishing Routine
1. **Check the 14-day calendar (`/admin/schedule`)**:
   - Inspect the **Next 14 days (IST)** grid at the top of `/admin/schedule`.
   - Highlighted amber cards (`No drops scheduled`) show upcoming daily gaps.
2. **Upload new drops (`/admin/upload`)**:
   - Fill in `Title`, `Description`, `Category`, and comma-separated `Tags`.
   - If an identical title already exists in the gallery, a non-blocking warning appears so you can confirm whether it is intentional.
   - Optionally set `Optional Drop Time (IST — Asia/Kolkata)`. The form displays the converted local and UTC timestamps below the input before submission.
   - Use **Upload component** for a single drop, or **Save and add another** to clear the form after upload and queue the next drop immediately.
3. **Assign or adjust drop times (`/admin/schedule`)**:
   - Leave `dropAt` blank during bulk upload and click **Auto-assign unscheduled** -> **Confirm auto-assign** on `/admin/schedule` to fill the next open `20:00 IST` daily slots (`2` drops per day by default).
   - Or set an exact IST time per row and click **Save**.

## 2. Validation Rules & Limits
- **Metadata**: `Title` (`<= 160` chars, required), `Description` (`<= 5000` chars, required), `Tags` (`<= 20` tags, each `<= 32` chars), `Category` (`navbar`, `footer`, `hero`, `card`, `form`, `other`).
- **Source archive (`.zip`)**: Maximum `5 MB` on upload (`Payload too large` / `413` above limit), validated by `ZipValidator` (no path traversal, symlinks, disallowed extensions, or zip bombs).
- **Screenshot (`.png` / `.jpg`)**: Maximum `5 MB`, processed by `ImagePreviewProcessor` into a watermarked 4:3 JPEG public preview; original image and zip stay in private storage.
- **Schedule time**: `dropAt` must be strictly in the future (`422` if in the past) and the component must be `UPCOMING` (`409` otherwise).

## 3. Fixing Rejected Uploads
- If an upload fails validation, the form displays the plain-language server error inline above the form without losing your entered metadata:
  - **`INVALID_UPLOAD` (400)**: Check that the zip contains valid React/Tailwind source files (no nested archives, disallowed binaries, or `../` paths) and the image is a valid non-corrupt PNG or JPEG.
  - **`PAYLOAD_TOO_LARGE` (413)**: Reduce asset sizes or remove unused files so both files stay under `5 MB`.
  - **`INVALID_SCHEDULE` (422)**: Pick a future IST date/time.

## 4. Fixing Mistakes & Unpublishing (`/admin`)
- **Fix a typo (`Edit`)**: Available for `UPCOMING` and unclaimed `AVAILABLE` components. Click **Edit** on the gallery row to update `title`, `description`, `tags`, or `category`.
- **Swap zip or screenshot (`Replace files`)**: Available for `UPCOMING` components only. Click **Replace files** to upload a new `.zip` and/or `.png`/`.jpg`; the server re-runs full validation, regenerates the watermarked preview, recomputes SHA-256, and removes superseded files.
- **Unpublish a mistake (`Delete`)**: Allowed for `UPCOMING` components, and for `AVAILABLE` components **only if no claims exist at all**. Click **Delete** -> **Confirm delete** in-page. Storage files are removed and an audit row is retained in `admin_audit_events`.
- **Immutability**: `HELD`, claimed, and `ACQUIRED` components are locked and return `409 Conflict` on edit, file replacement, or delete.

## 5. Admin Seeding & Operator Role / Password Management

### How `AdminSeedConfig` behaves (`backend/src/main/java/com/oneoff/config/AdminSeedConfig.java` lines 48–66)
- **Startup order**: `AdminSeedConfig` implements `ApplicationRunner`, so the initial `ADMIN` row is seeded before the application finishes startup and accepts HTTP registrations.
- **Changing `ADMIN_EMAIL`**: Line 53 checks `userRepository.existsByEmailIgnoreCase(adminEmail)`. If `ADMIN_EMAIL` differs from an existing admin in the database, `existsByEmailIgnoreCase` returns `false`, so a **second `ADMIN` account** is created while the old admin remains untouched.
- **Changing `ADMIN_PASSWORD`**: If an account with `ADMIN_EMAIL` already exists, `AdminSeedConfig.run` returns immediately at line 54—it **does not** overwrite the existing admin's `password_hash`.
- **Pre-existing `MEMBER` with `ADMIN_EMAIL`**: If a normal `MEMBER` already exists with `ADMIN_EMAIL`, `existsByEmailIgnoreCase` returns `true` and `AdminSeedConfig.run` returns at line 54 without promoting or modifying that account.

### Role Claims & Stale Tokens
- `JwtService.generateAccessToken` (`JwtService.java` lines 47–58) embeds `role` in the signed access JWT, and `JwtAuthenticationFilter` (`JwtAuthenticationFilter.java` lines 41–45) builds authorities from that JWT claim rather than querying the database per request.
- When an operator promotes/demotes a user or rotates a password, `OperatorService` revokes all active rows in `refresh_tokens` for that user. Existing access tokens remain valid until their short TTL expires (`900s` / 15 min by default), while any refresh attempt fails with `401 Unauthorized` (and new logins/refreshes always read the current `role` from the `users` table).

### Operator Procedure (Promote, Demote, Rotate Password)
Use the server-side `OperatorCommandRunner` (`--spring.main.web-application-type=none --spring.task.scheduling.enabled=false`) so passwords are hashed with the exact `Argon2PasswordEncoder(16, 32, 1, 19456, 2)` bean, all active refresh tokens are revoked, and an audit row is written to `admin_audit_events` (`PROMOTE_ADMIN`, `DEMOTE_ADMIN`, `ROTATE_ADMIN_PASSWORD`):

```bash
# Promote an existing registered user to ADMIN
docker compose run --rm --no-deps \
  -e ONEOFF_OP_ACTION=promote \
  -e ONEOFF_OP_EMAIL="user@example.com" \
  backend --spring.main.web-application-type=none --spring.task.scheduling.enabled=false

# Demote an ADMIN back to MEMBER
docker compose run --rm --no-deps \
  -e ONEOFF_OP_ACTION=demote \
  -e ONEOFF_OP_EMAIL="user@example.com" \
  backend --spring.main.web-application-type=none --spring.task.scheduling.enabled=false

# Rotate an admin (or user) password (minimum 12 chars)
docker compose run --rm --no-deps \
  -e ONEOFF_OP_ACTION=rotate-password \
  -e ONEOFF_OP_EMAIL="admin@oneoff.local" \
  -e ONEOFF_OP_PASSWORD="<new-strong-password>" \
  backend --spring.main.web-application-type=none --spring.task.scheduling.enabled=false
```
