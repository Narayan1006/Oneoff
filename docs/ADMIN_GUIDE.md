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
