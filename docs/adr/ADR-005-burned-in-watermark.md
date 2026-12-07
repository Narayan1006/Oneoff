# ADR-005: Server-Side Burned-In Watermark with Private Originals

## Context
Public previews must be attractive enough to evaluate, but degraded enough that raw high-res assets are not given away for free.

## Decision
Store Admin-uploaded original images in **private storage** (never served) and generate a **downscaled (max 800px), compressed, tiled-watermark JPEG** on upload, burning a **two-pass diagonal watermark** directly into the pixel data: a dark pass (`rgb(30,30,30)` at `0.21` alpha, offset by `2px`) plus a light pass (`rgb(220,220,220)` at `0.24` alpha) with `step-x-gap: 60` and `step-y-multiplier: 3` (Variant B). Text, light/dark opacities, angle, offset, and tile spacing are configurable via `oneoff.watermark.*`. Existing previews are not regenerated automatically; re-upload affected components via `POST /api/admin/components` (or reset the `e2e` volume) to apply the updated watermark.

## Alternatives
1. **CSS / HTML Overlay Watermark** — trivial to bypass via browser DevTools or direct image URL access.
2. **Per-Viewer Dynamic Watermark (username burned on every request)** — high CPU cost on every `GET /preview`, prevents caching, and is out of scope for v1 (listed as future work).

## Consequences
- **Positive**: Public endpoints only ever touch watermarked, low-res files; previews can be cached safely; configurable strength lets the Admin tune the protection-vs-aesthetics tradeoff.
- **Negative**: Does not stop screenshots or AI watermark removal (acknowledged in Honesty Rule).

## Interview Defense
A CSS overlay watermark can be deleted in two seconds in DevTools, so we burn a tiled diagonal watermark directly into the image pixels on upload and keep originals in private storage. We avoided per-viewer dynamic watermarking in v1 because re-encoding images on every read would hurt latency and block caching. We also expose watermark strength as a config setting because stronger watermarks deter casual reuse at the cost of visual appeal.
