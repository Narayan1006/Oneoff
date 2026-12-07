# OneOff Design System & Visual Direction

Quiet, editorial UI in warm cream and butter yellow — built to showcase one-owner React UI drops with generous whitespace and restrained typography. No reference screenshots were attached; this system implements the OneOff editorial token specification directly.

## 1. Color Tokens & Contrast

All palette tokens live in `frontend/src/index.css` under `@theme`.

| Token | Hex / Value | Role |
|---|---|---|
| `--color-surface` | `#FFFDF6` | Page background (warm cream) |
| `--color-surface-elevated` | `#FFFFFF` | Cards, forms, modals, floating hold pill |
| `--color-accent-tint` | `#FFF1B8` | Highlighted headline word, subtle tint |
| `--color-accent` | `#FFD84D` | Primary CTA fill (`Hold`, `Sign in`, `Register`) |
| `--color-accent-hover` | `#F5CA32` | Primary CTA hover |
| `--color-accent-detail` | `#F2B705` | Status dot (`Live now`) and subtle rule accents |
| `--color-ink` | `#1C1A14` | Primary text, headings, CTA ink |
| `--color-ink-muted` | `#686354` | Secondary copy, labels, timestamps |
| `--color-border` | `rgba(28, 26, 20, 0.10)` | Hairline borders and dividers |
| `--color-control-border` | `#948E7D` | Form control and filter pill borders (`>= 3:1`) |

### Contrast Adjustments
- `--color-ink-muted` was darkened from `#7A7565` to **`#686354`** so muted text and placeholders clear WCAG 2.1 AA (`>= 4.5:1`) on every surface:
  - `#686354` on `#FFFDF6`: **5.88:1**
  - `#686354` on `#FFFFFF`: **6.00:1**
  - `#686354` on `#FFF1B8`: **5.36:1**
- `--color-control-border` (`#948E7D`) clears WCAG 2.1 non-text contrast (`>= 3:1`) for inputs, selects, textareas, and filter pills:
  - `#948E7D` on `#FFFDF6`: **3.21:1**
  - `#948E7D` on `#FFFFFF`: **3.27:1**
- Primary ink `#1C1A14` on primary yellow `#FFD84D` is **12.28:1** (AAA).
- Yellow is reserved for primary actions, live status indicators, selected filter pills (`#FFF1B8` tint + `#1C1A14` border), and the single marker-highlighted word (`::after` lower 45%, `-1deg`) per page.

### Focus Ring Contrast (WCAG Non-Text >= 3:1)
Every interactive element (`<a>` links, `<button>` CTAs, `<input>` fields, `<select>` filters, filter/tag chips, clickable card links, and the mobile `Menu` button) inherits the global `:focus-visible` rule in `frontend/src/index.css`:
- `outline: 2px solid #1C1A14; outline-offset: 2px; box-shadow: 0 0 0 4px #FFD84D;`
- Measured contrast of `#1C1A14` (`L = 0.0117`) against every adjacent surface:
  - vs `#FFFDF6` (page cream — nav links, skip link, back link, selects, cards): **16.69:1**
  - vs `#FFFFFF` (elevated card/form/menu button): **17.02:1**
  - vs `#FFD84D` (yellow halo & primary CTA buttons): **12.28:1**
  - vs `#F7F4E9` (muted chip/badge fill): **15.65:1**
  - vs `#FFF1B8` (yellow tint): **15.20:1**

## 2. Typography

All fonts are **self-hosted** via `@fontsource` (`.woff2`/`.woff` emitted as real files with `assetsInlineLimit: 0` in `frontend/vite.config.ts`) so the strict `font-src 'self'` CSP holds with zero external font requests and zero `data:` font URIs. The primary body font (`plus-jakarta-sans-latin-400-normal-*.woff2`) is injected as `<link rel="preload" as="font" type="font/woff2" crossorigin />` in `dist/index.html` by `preloadMainFontPlugin` in `frontend/vite.config.ts`.

- **UI / Headings**: `Plus Jakarta Sans` (`400` preloaded — `11.82 kB`, `500` — `12.31 kB`, `600` — `12.19 kB`) — `--font-sans`
- **Editorial Italic Accent**: `Instrument Serif` (`400` italic — `22.13 kB`) — `--font-serif`, used selectively for one highlighted word in the hero (`Today's drops`), the brand word in auth titles, and `@handle` owner attribution
- **Code / Technical / Timers**: `JetBrains Mono` (`400` only — `21.17 kB`) — `--font-mono`, paired with `tabular-nums` for countdowns, section numbers (`01`, `02`, `03`), and component tags
- **Total Latin `.woff2` payload**: **79.62 kB** across 5 font faces (all subsetted via `@fontsource` `unicode-range`).

### Type Scale
- Hero `<h1>`: `clamp(2.25rem, 4.2vw, 3.25rem)`, weight `600`, `line-height: 1.08`, `letter-spacing: -0.025em`
- Section `<h2>`: `1.125rem` (`18px`), weight `600`, paired with `01`/`02`/`03` mono index
- Body: `0.9375rem`–`1rem`, `line-height: 1.6`
- Micro metadata / tags: `0.75rem` (`12px`), `JetBrains Mono`

## 3. Layout & Spacing

- **Container**: `max-w-[1080px]`, centered with `px-5`, bottom padding `pb-28` to clear the floating hold pill.
- **TopBar**: Single-row sticky header (`56px` height) with `1px` bottom hairline; turns translucent (`bg-surface/85 backdrop-blur-sm`) on scroll. Mobile (`< sm`) collapses links into a `Menu` button opening a focus-trapped sheet dialog (`Esc` to close, focus returned to trigger).
- **Drop Feed**:
  - **Filters**: Two accessible pill groups (`Status` and `Category`) with `aria-pressed`, horizontally scrollable on mobile with no visible scrollbar, synced to URL query parameters.
  - `01 Live now`: Deterministic order (`dropAt DESC, createdAt DESC, id DESC`). At `1024px+`, the first live item renders as a 2-column feature (~60% preview `<= 800px` wide, right side category/title/1-line description/tags/status/`View →` link); remaining live items sit in a 3-column grid.
  - `02 Dropping soon`: Deterministic order (`dropAt ASC NULLS LAST, id ASC`). Shows the next 6 upcoming items by default with a `"See all upcoming"` toggle and live `tabular-nums` countdowns.
  - `03 Acquired`: Deterministic order (`confirmedAt DESC, id DESC`). Quieter horizontal list rows with `Instrument Serif` (`1.08em`) italic `@handle` owner attribution.
- **High-DPI Preview Tradeoff**: Server-processed previews are capped at `800px` wide to keep payload small and watermark tile spacing uniform. On `2x` Retina displays at `1024px+`, the featured card preview (~560–615px CSS width) scales `800px` up by ~1.4–1.5x rather than full `2x` (`1600px`); accepted as a deliberate bandwidth/watermark-consistency tradeoff.
- **Quota Indicator**: Compact 3-dot meter showing active/confirmed slots out of 3.

## 4. Component Rules

- **Cards**: Single `rounded-[20px]` frame per preview (`1px solid var(--color-border)`, `#FFFFFF` surface, `4:3` preview image, no box-in-box nesting) with metadata below and gentle hover lift (`-translate-y-0.5` + stronger border).
- **Buttons & Visitor CTAs**:
  - Primary CTA: pill (`rounded-full`), `#FFD84D` fill, `#1C1A14` text, `font-semibold`.
  - Secondary: pill (`rounded-full`), `1px` border, `#FFFFFF` fill.
  - Signed-out visitors on `AVAILABLE` detail pages see an active `"Sign in to claim"` primary pill (preserving `?redirect=`) and `"Create an account"` link rather than a disabled Hold button. Disabled states are reserved for `UPCOMING` (`Not yet live` / `Opens at <local time>`) and `ACQUIRED` (`Already acquired`).
- **Forms & Auth Pages**: Two-column desktop layout on `/login` and `/register` (form left, quiet preview panel with `"Every component has exactly one owner."` right; mobile shows the form only). Inputs use `rounded-[12px]`, `1px solid #948E7D` (`--color-control-border`), `#686354` placeholders, and `:focus-visible` ring (`2px solid #1C1A14` + `4px` `#FFD84D` halo). Headings keep `OneOff account` together (`whitespace-nowrap`) to avoid orphan wraps at `390px`.
- **Active Hold Banner**: Floating bottom-center pill (`rounded-full`) with live countdown, quick link to the held component, and `1px` hairline border.

## 5. Motion & Accessibility

- Single subtle entrance keyframe (`fade-up`, `220ms cubic-bezier(0.22, 1, 0.36, 1)`) on feed cards.
- `@media (prefers-reduced-motion: reduce)` disables animations and transitions globally.
- Route changes (after initial load) move focus to the target page's `<h1>` for screen readers without drawing a visual focus box around the heading block.
- Extended `@axe-core/playwright` audit passes with `0` violations across `/`, mobile menu, `/components/:id` (with and without active hold), `/login`, `/register`, `/me/claims`, and `/me/components`.

## 6. AI-Look Traps Avoided

- No generic purple/indigo gradients, glassmorphic dark blobs, or neon glow shadows.
- No fake marketing hero banners, stock testimonials, or feature-checklist grids above the product.
- No pill/badge overload — max one status chip and concise mono tags per card.
- No multi-row navbars or crowded footer link farms.
- No external Google Fonts CDN calls (preserves `font-src 'self'`).
