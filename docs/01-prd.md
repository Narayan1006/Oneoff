# OneOff — Product Requirements Document (PRD)

## 1. Five-Line PRD

| Aspect | Summary |
| --- | --- |
| **Problem** | AI-generated UI components are usually shared freely or cloned endlessly, leaving no real scarcity, ownership, or concurrency-safe claiming. |
| **Solution** | OneOff drops AI-generated React + Tailwind components on a daily schedule where each component can be acquired by **exactly one** user. |
| **User** | College friends and developers (Members), public browsers (Visitors), and the platform creator (Admin). |
| **Success** | Zero double-claims under concurrent load, strict owner-only source access, and `[ADD_METRIC]` active users over `[ADD_METRIC]` weeks. |
| **Differentiator** | Database-enforced single-claim correctness, burned-in watermarked previews, safe untrusted-upload handling, and owner-scoped AI tweaking. |

---

## 2. Honesty Rule (What OneOff Does and Does Not Guarantee)

OneOff **does not claim to prevent copying**. A screenshot of a preview image cannot be technically prevented in a web browser.

OneOff enforces:
1. **Ownership records** — a permanent database record linking one component to one owner.
2. **One-claim-only guarantee** — atomic database locks and constraints ensure at most one user can ever acquire a component.
3. **Access control on source code** — source zips and original images live in private storage and are served only to the verified owner.
4. **Watermarked low-resolution previews** — public previews are resized, compressed, and watermarked in the image pixels.
5. **Leak traceability** — delivered source files embed license and owner IDs in header comments and store SHA-256 hashes (honest note: comments can be stripped; this is traceability, not DRM).

---

## 3. Personas & Top 3 Goals

| Persona | Role | Top 3 Goals |
| --- | --- | --- |
| **Visitor** | Unauthenticated browser | 1. Browse upcoming and available drops with countdowns.<br>2. View watermarked previews and component metadata.<br>3. Search components via semantic AI search. |
| **Member** | Authenticated user | 1. Claim an available component within the rolling 7-day quota.<br>2. Download the exclusive source zip for owned components.<br>3. Tweak owned components using the AI assistant into new versioned zips. |
| **Admin** | Platform operator (seeded only) | 1. Upload component source zips and preview images safely.<br>2. Schedule drops (default: 2/day at 20:00 IST) and use AI upload helper.<br>3. Monitor user quotas, AI usage, and platform health. |

---

## 4. Goals & Non-Goals (v1)

### Goals
- Guarantee exactly-one acquisition per component under concurrent requests.
- Enforce a rolling 7-day quota (max 3 active holds/acquisitions, max 1 active hold at a time).
- Serve only watermarked, downscaled previews publicly; keep originals and source zips private.
- Deliver owner-only source zips with audit logging, license file, and versioned AI tweaks.
- Run all AI features safely through the existing service layer with mockable models for CI.

### Non-Goals (Explicitly Out of Scope for v1)
- Real payment processing (v1 uses a `PaymentGateway` interface with a mock implementation).
- Multi-seller marketplace (Admin is the sole uploader).
- Mobile native app.
- Per-viewer dynamic watermarks (username burned per viewer).
- GIF previews (v1 supports static PNG/JPG image previews only).
- Live code preview, iframe rendering, or sandboxed server-side execution of uploaded code.
- Server-side headless-browser screenshot generation.
- Frameworks beyond React + Tailwind CSS.
- Social features (comments, likes, following, public user profiles beyond `@username` badge).

---

## 5. Success Metrics

| Metric | Target | Status |
| --- | --- | --- |
| Single-component concurrency | 100 parallel claim requests on 1 component -> **exactly 1** succeeds | Testable in CI (M6) |
| Quota concurrency | 1 user, 5 parallel hold requests on 5 components -> **exactly 1** succeeds (max 1 active hold); 3-per-7-day quota enforced | Testable in CI (M5) |
| Claim p95 latency under load | `< [ADD_METRIC] ms` at `[ADD_METRIC]` concurrent users | `[ADD_METRIC]` |
| Real user adoption | `10 to 20` active college users over `2` weeks | `[ADD_METRIC]` |
| Daily drop reliability | `100%` of scheduled drops become claimable at `drop_at` | Testable in CI (M4) |
| CI pass rate | `100%` green on GitHub Actions without external API keys | Testable in CI (M1–M11) |
