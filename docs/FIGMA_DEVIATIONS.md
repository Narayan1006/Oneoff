# Figma Reference vs. OneOff Frontend — Deviation Audit

Comparison generated against `figma-reference` (running in Docker on port `4174` with Unsplash URLs intercepted and replaced by live `e2e` component preview PNGs) and OneOff (`oneoff-e2e` profile) at `1280x800` and `390x844`, plus real-viewport checks (`fullPage: false`) at `390`, `768`, `1280`, and `1600`.

## 1. Shell, Header & Navigation (`App.tsx`, `MobileMenu`)

| Area | Figma Reference | OneOff App | Classification | Reason / Action |
| --- | --- | --- | --- | --- |
| Top prototype bar | Dark bar `Design review · Phase 07` + view switcher buttons (`System`, `Feed`, etc.) | Absent | **Intentional** | Prototype-only review bar excluded from production build. |
| Header surface & border | `bg-surface/94` + `1px solid #201A18` bottom border, `max-w-[1180px]` | `bg-surface/94` (`#F7F1E8` at 94%) + `1px solid #201A18` bottom border, `max-w-[1440px]` | **Intentional** | Widened to `1440px` per user request to eliminate large desktop side margins while keeping `<= 1440px` readability. |
| Nav links | Always renders `Drops`, `My Claims`, `My Components` | Renders `My Claims`, `My Components`, `Admin` dynamically from `useAuth()` | **Intentional** | Security & real auth behavior: private routes and `Admin` link only appear for authenticated users / `ADMIN` role. |
| Footer | Static footer with `"Preview photography from Unsplash"` | Absent | **Intentional** | No Unsplash imagery is used; previews come exclusively from `/api/components/:id/preview` (`img-src 'self' data: blob:`). |
| Mobile menu (`390x844`) | Full-screen `#F7F1E8` sheet with numbered `01–04` links + auth actions | Identical layout with focus trap, `Esc` return to `Menu`, and `>= 12px` (`text-xs`) numerals | **Intentional** | Replaced `text-[10px]` numerals with `text-xs` (`12px`) for minimum readable font size (`>= 12px`). |

## 2. Drop Feed (`DropFeedPage.tsx`, `ComponentCard.tsx`)

| Area | Figma Reference | OneOff App | Classification | Reason / Action |
| --- | --- | --- | --- | --- |
| Hero & Index bar | `One thing. One owner.` (`Instrument Serif` italic + burgundy underline), `Index` filter bar | Matches typography, burgundy underline, pill status filters, and category tabs | **Intentional** | All `text-[9px]` / `text-[10px]` labels upgraded to `text-xs` (`12px`). |
| `01 Live now` section | 1 featured 12-col card (`lg:col-span-8` preview + `lg:col-span-4` details) + numbered text rows | Featured 12-col card + 3-col preview grid (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`) | **Intentional** | Preserves visual watermarked previews on all live drops rather than collapsing to text-only rows. |
| `02 Dropping soon` band (`1600px`) | Full-bleed `#EAD6D3` (`accent-tint`) band spanning `100vw` | Initially constrained to `max-w-[1440px]` (`-mx-5 sm:-mx-8`), leaving `#F7F1E8` margins at `1600px` (`viewport-band-1600.png`) | **Fix now** (Fixed) | Updated to `relative left-1/2 w-screen -translate-x-1/2` with inner `mx-auto max-w-[1440px]` and `overflow-x-hidden` on root wrapper. |
| `02 Dropping soon` cards | Numbered countdown rows without preview thumbnails | 3-col preview cards with live `Countdown` and local drop timestamp | **Intentional** | Matches existing `PublicPages.test.tsx` and API card contract. |
| `03 Acquired` section | 2-col `Permanent record` split (`0.42fr / 1fr`) with text rows | 2-col `Permanent record` split (`0.42fr / 1fr`) with `48px` thumbnail + `Acquired by @handle` | **Intentional** | Keeps thumbnail preview on acquired rows while matching the 2-column ledger layout. |
| `04 Feed states` specimen | Static 3-card specimen (`Skeleton`, `Empty`, `Error`) rendered below feed | Real conditional `FeedSkeleton`, empty filter card, and `OutageRetryState` | **Intentional** | Specimen removed; real loading/empty/outage states render dynamically from API state. |

## 3. Component Detail & Hold Flow (`ComponentDetailPage.tsx`, `ActiveHoldBanner.tsx`)

| Area | Figma Reference | OneOff App | Classification | Reason / Action |
| --- | --- | --- | --- | --- |
| Detail layout | `8/4` split (`lg:col-span-8` preview + burgundy corner accent + 3-col metadata strip, `lg:col-span-4` sticky action card) | Same `8/4` split, corner accent, 3-col metadata strip (`Category`, `Preview`, `License`), and sticky action card | **Intentional** | Metadata displays real backend fields (`Category`, `Watermarked 4:3`, `Single owner`) instead of mock edition numbers. |
| `HELD` status label | Shows `"Held by you"` when the current user owns the hold | Previously showed `"Currently held by another member"` even when held by the current user (`viewport-holdbar-390.png`) | **Fix now** (Fixed) | Updated `ComponentDetailPage.tsx` to check `quota?.activeHold?.componentId === item.id` and display `"Held by you"`. |
| Hold bar & Toast overlap (`390x844`) | Floating pill hold bar at `bottom-4` | `ToastProvider` at `bottom-20` overlapped `ActiveHoldBanner` at `390x844` and `768x1024` (`viewport-holdbar-390.png`) | **Fix now** (Fixed) | Moved `ToastProvider` viewport to `top-20 right-4` so toasts never collide with the bottom hold bar at any viewport width. |
| `Field notes / 0017` footer | Static 2-col marketing copy at bottom of component page | Absent | **Not applicable** | Prototype filler copy; omitted to keep real component pages focused on state, countdown, and claim controls. |

## 4. Auth (`LoginPage.tsx`, `RegisterPage.tsx`)

| Area | Figma Reference | OneOff App | Classification | Reason / Action |
| --- | --- | --- | --- | --- |
| Split grid | `lg:grid-cols-[0.9fr_1.1fr]` with `#EAD6D3` right panel + tilted preview card | Same `0.9fr / 1.1fr` split, `#EAD6D3` right panel, and tilted preview card sourced from live `AVAILABLE` API item | **Intentional** | Removed prototype `Auth specimen` bar (`Default / Errors / Rate Limit / Loading`) and `Forgot password?` link (no password-reset backend endpoint). |
| Form controls | `rounded-[12px]`, `min-h-[44px]` inputs, `#756B65` border (`>= 3:1`) | Same radii and `#756B65` control border; verified `>= 3:1` in `themeContrast.test.ts` | **Intentional** | Accessibility preserved. |

## 5. My Claims & My Components (`MyClaimsPage.tsx`, `MyComponentsPage.tsx`)

| Area | Figma Reference | OneOff App | Classification | Reason / Action |
| --- | --- | --- | --- | --- |
| Header & Quota bar | `Your OneOff ledger.` + full-width `#EAD6D3` 3-col quota bar + tabs | `My Claims` / `My Components` headers with `#EAD6D3` quota meter pill + `Confirm` / `Cancel` / `Download zip` actions | **Intentional** | Preserves separate `/me/claims` and `/me/components` routes and all existing `ClaimFlows.test.tsx` selectors. |

## 6. Admin Console (`AdminGalleryPage.tsx`, `AdminUploadPage.tsx`, `AdminSchedulePage.tsx`, `AdminRoute.tsx`)

| Area | Figma Reference | OneOff App | Classification | Reason / Action |
| --- | --- | --- | --- | --- |
| Admin console | Single tabbed `Component desk` with mock state pills (`Default / Errors / Uploading / Success`) | Dedicated `/admin`, `/admin/upload`, `/admin/schedule` routes + `NotAllowedView` for non-admins | **Intentional** | Keeps real multipart upload, IST-to-UTC schedule editing, auto-assign confirmation, and role-based route guards intact. |

## 7. Utility States (`NotFoundPage.tsx`, `SessionExpiredBanner.tsx`, `OutageRetryState.tsx`, `ToastProvider.tsx`)

| Area | Figma Reference | OneOff App | Classification | Reason / Action |
| --- | --- | --- | --- | --- |
| 404 Page | Split `404` display number (`#8F2638`) + `border-l border-ink` + message + `Return to drops` | Previously centered card; updated to split `404` editorial layout (`NotFoundPage.tsx`) | **Fix now** (Fixed) | Updated `NotFoundPage.tsx` to match the split `404` editorial layout while keeping `Page not found` heading and `Return to drops` link. |
| Session expired, Outage, Toasts | Static showcase specimens under `Utility` tab | Real `SessionExpiredBanner` (on auth failure, with `?redirect=` return), `OutageRetryState` (across feed/claims/owned/admin), and `aria-live="polite"` `ToastProvider` | **Intentional** | Wired to real `AuthProvider`, `useAbortableQuery`, and user actions with reduced-motion support. |
