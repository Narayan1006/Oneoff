# OneOff Production Launch & Upload Plan

## How Feed Ordering Works
`ComponentRepository.findPublicFiltered` orders `AVAILABLE` (`Live now`) components by **`createdAt DESC`** (most recently uploaded first).
- Whichever `AVAILABLE` component is **uploaded last** becomes the first (large 2-column featured) card in `01 Live now`.
- `ComponentRepository.findUnscheduledUpcoming` (used by `POST /api/admin/schedule/auto-assign`) assigns unscheduled `UPCOMING` components in **`createdAt ASC`** order, **2 per day at 20:00 IST** (`14:30:00Z`).

> **Important**: Components uploaded to a local `e2e` or `dev` database live only in that local Postgres + storage volume and are **not** carried over to a deployed production server. Run these commands against your production `API_BASE_URL` when ready.

---

## Environment Variables (set in your shell, never commit)
```powershell
$env:API_BASE_URL="https://api.your-domain.example"
$env:ADMIN_EMAIL="admin@your-domain.example"
$env:ADMIN_PASSWORD="<your-production-admin-password>"
```

*(On Windows Docker Desktop against a local stack, use `http://host.docker.internal:<port>` without `--network host`.)*

---

## Day 0: Live Set (`05, 15, 13, 21, 08, 03`)
Upload in reverse order so **`05-split-hero-proof`** has the newest `createdAt` and leads `01 Live now` as the featured 2-column card (or upload `15` last if you want `15-bento-feature-grid` to lead). Each `--schedule --schedule-count 1` call schedules that component to drop **2 minutes from now**:

```powershell
foreach ($slug in @(
  "03-floating-pill-navbar",
  "08-dark-grid-code-hero",
  "21-command-palette",
  "13-pricing-toggle-card",
  "15-bento-feature-grid",
  "05-split-hero-proof"
)) {
  docker run --rm -e API_BASE_URL -e ADMIN_EMAIL -e ADMIN_PASSWORD -v "${PWD}\seed-components:/work" -w /work/tools node:22.14.0-alpine node upload.mjs --only $slug --schedule --schedule-count 1
}
```

---

## Day 1+: Auto-Assigned Queue (2 per day at 20:00 IST)
Upload Day 1 (`10, 14`), Day 2 (`07, 24`), and the remaining 14 components in order without `--schedule` first (leaving them unscheduled `UPCOMING`), then run auto-assign once via `POST /api/admin/schedule/auto-assign` (or upload each batch with `--schedule --schedule-count 0` so `upload.mjs` invokes `auto-assign` automatically):

```powershell
# Day 1 (10, 14), Day 2 (07, 24), then remaining 14 components
foreach ($slug in @(
  "10-newsletter-footer",
  "14-testimonial-pull-quote",
  "07-product-hero-browser",
  "24-sortable-table",
  "01-quiet-navbar",
  "02-grouped-dropdown-navbar",
  "04-mobile-drawer-nav",
  "06-type-only-centered-hero",
  "09-editorial-hero-numerals",
  "11-minimal-status-footer",
  "12-giant-wordmark-footer",
  "16-metric-sparkline-cards",
  "17-team-member-card",
  "18-signin-passkey-form",
  "19-onboarding-stepper",
  "20-contact-validation-form",
  "22-toast-stack",
  "23-faq-accordion"
)) {
  docker run --rm -e API_BASE_URL -e ADMIN_EMAIL -e ADMIN_PASSWORD -v "${PWD}\seed-components:/work" -w /work/tools node:22.14.0-alpine node upload.mjs --only $slug
}

# Assign all unscheduled UPCOMING components (2/day at 20:00 IST) in createdAt ASC order
docker run --rm -e API_BASE_URL -e ADMIN_EMAIL -e ADMIN_PASSWORD -v "${PWD}\seed-components:/work" -w /work/tools node:22.14.0-alpine sh -c "node -e '
  (async () => {
    const login = await fetch(process.env.API_BASE_URL + \"/api/auth/login\", {
      method: \"POST\", headers: {\"Content-Type\":\"application/json\"},
      body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD })
    });
    const { accessToken } = await login.json();
    const res = await fetch(process.env.API_BASE_URL + \"/api/admin/schedule/auto-assign\", {
      method: \"POST\", headers: { Authorization: \"Bearer \" + accessToken }
    });
    console.log(await res.text());
  })();
'"
```

All commands omit `--allow-duplicate-titles`, so re-running is safe and idempotent (existing titles are skipped).
