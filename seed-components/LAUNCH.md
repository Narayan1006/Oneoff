# OneOff Production Launch & Upload Plan

## How Feed Ordering Works
`ComponentRepository` orders each section deterministically:
- **`Live now` (`AVAILABLE`)**: effective `dropAt DESC`, then `createdAt DESC`, then `id DESC` (most recently dropped item leads as the 2-column featured card).
- **`Dropping soon` (`UPCOMING`)**: `dropAt ASC NULLS LAST`, then `id ASC`.
- **`Acquired` (`ACQUIRED`)**: `confirmedAt DESC`, then `id DESC`.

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

## Day 0: Live Set (`05, 15, 13, 21, 08, 03`) with Distinct Drop Times
Upload all 6 Day 0 components (in any order), then assign distinct `dropAt` timestamps (each 10 seconds apart, at least 2 minutes in the future) so **`05-split-hero-proof`** has the most recent `dropAt` and leads `01 Live now` (or swap `05` and `15`'s timestamps to put `15-bento-feature-grid` first):

```powershell
$day0 = @(
  @{ slug = "03-floating-pill-navbar"; offsetSec = 130 },
  @{ slug = "08-dark-grid-code-hero"; offsetSec = 140 },
  @{ slug = "21-command-palette"; offsetSec = 150 },
  @{ slug = "13-pricing-toggle-card"; offsetSec = 160 },
  @{ slug = "15-bento-feature-grid"; offsetSec = 170 },
  @{ slug = "05-split-hero-proof"; offsetSec = 180 }
)

foreach ($entry in $day0) {
  docker run --rm -e API_BASE_URL -e ADMIN_EMAIL -e ADMIN_PASSWORD -v "${PWD}\seed-components:/work" -w /work/tools node:22.14.0-alpine node upload.mjs --only $entry.slug
}

# Schedule each Day 0 component with its distinct dropAt timestamp
docker run --rm -e API_BASE_URL -e ADMIN_EMAIL -e ADMIN_PASSWORD -v "${PWD}\seed-components:/work" -w /work/tools node:22.14.0-alpine sh -c "node -e '
  (async () => {
    const base = process.env.API_BASE_URL;
    const login = await fetch(base + \"/api/auth/login\", {
      method: \"POST\", headers: {\"Content-Type\":\"application/json\"},
      body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD })
    });
    const { accessToken } = await login.json();
    const sched = await (await fetch(base + \"/api/admin/schedule\", { headers: { Authorization: \"Bearer \" + accessToken } })).json();
    const offsets = {
      \"Floating pill navbar\": 130, \"Dark grid code hero\": 140, \"Command palette\": 150,
      \"Pricing toggle card\": 160, \"Bento feature grid\": 170, \"Split hero proof\": 180
    };
    const now = Date.now();
    for (const item of sched) {
      if (!(item.title in offsets)) continue;
      const dropAt = new Date(now + offsets[item.title] * 1000).toISOString();
      const res = await fetch(base + \"/api/admin/components/\" + item.id + \"/schedule\", {
        method: \"PUT\", headers: { Authorization: \"Bearer \" + accessToken, \"Content-Type\": \"application/json\" },
        body: JSON.stringify({ dropAt })
      });
      console.log(item.title, \"->\", res.status, dropAt);
    }
  })();
'"
```

---

## Day 1+: Auto-Assigned Queue (2 per day at 20:00 IST)
Upload Day 1 (`10, 14`), Day 2 (`07, 24`), and the remaining 14 components in order, then call `POST /api/admin/schedule/auto-assign`:

```powershell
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

All `upload.mjs` commands omit `--allow-duplicate-titles`, so re-running is safe and idempotent (existing titles are skipped).
