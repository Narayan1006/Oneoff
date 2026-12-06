# OneOff — Functional & Non-Functional Requirements

## 1. Glossary

| Term | Definition |
| --- | --- |
| **Component** | A React + Tailwind UI unit (`.jsx` files + metadata + preview) uploaded by an Admin and dropped once. |
| **Drop** | The scheduled release event (`drop_at` timestamp) when an `UPCOMING` component becomes `AVAILABLE`. |
| **Hold** | A temporary 10-minute reservation (`HELD` claim) on a component by one Member before confirmation. |
| **Claim** | A Member's attempt to reserve (`HELD`) and confirm (`CONFIRMED`) ownership of a component. |
| **Acquire / Acquired** | The terminal state (`ACQUIRED`) of a component once its claim is `CONFIRMED`. |
| **Owner** | The single Member whose claim on a component is `CONFIRMED`. |
| **Idempotency Key** | A client-supplied unique header (`Idempotency-Key`) ensuring repeated identical requests return the same result without duplicating side effects. |
| **Rolling 7-Day Window** | The exact 168-hour period ending at the current timestamp (`now - 7 days` to `now`), avoiding calendar-week timezone bugs. |
| **Zip Slip** | A directory traversal attack where a zip entry path contains `../` to write files outside the target directory. |
| **Zip Bomb** | A small compressed archive that expands to an enormous size on extraction to exhaust disk or memory. |
| **IDOR** | Insecure Direct Object Reference: accessing another user's private resource by guessing or changing an ID in the URL. |

---

## 2. Functional Requirements

*IDs are permanent and never reused.*

### Auth & Roles
| ID | Requirement | Acceptance Criterion |
| --- | --- | --- |
| **FR-1** | Users can register as `MEMBER` with unique email, unique case-insensitive `handle` (3–20 chars, `[a-zA-Z0-9_]`), and password hashed with Argon2id. | `POST /api/auth/register` creates a `MEMBER` (ignoring any role field in payload) and returns 201; duplicate email/handle returns 409. |
| **FR-2** | Users can log in and receive a short-lived JWT access token and a refresh token. | `POST /api/auth/login` with valid credentials returns access + refresh tokens; invalid credentials return 401. |
| **FR-3** | Users can exchange a valid refresh token for a new access token; refresh tokens cannot access API endpoints. | `POST /api/auth/refresh` returns a new access token; presenting a refresh token as a `Bearer` token on `/api/claims` returns 401. |
| **FR-4** | `ADMIN` accounts are created only via seed/config; role checks enforce `VISITOR`, `MEMBER`, and `ADMIN` boundaries. | Unauthenticated request to protected route returns 401; `MEMBER` calling `/api/admin/**` returns 403. |

### Upload, Validation & Preview Pipeline
| ID | Requirement | Acceptance Criterion |
| --- | --- | --- |
| **FR-5** | Admin can upload a component with title, description, tags, category (`navbar`, `footer`, `hero`, `card`, `form`, `other`), `drop_at`, source zip, and screenshot (PNG/JPG). | `POST /api/admin/components` stores private originals, generates public watermarked preview, and returns 201 with component ID. |
| **FR-6** | Zip upload validation allows only `.jsx`, `.js`, `.css`, `.json`, `.md`, `.txt` and rejects `node_modules`, executables, symlinks, absolute paths, zip slip, and zip bombs. | Uploading a zip with `../evil.txt`, `.exe`, `node_modules/`, or exceeding size/ratio/entry limits returns 400 and writes nothing to storage. |
| **FR-7** | Uploaded code is never executed, compiled, or rendered on the server. | Upload pipeline performs only archive inspection, file-type/size checks, and byte storage; no Node/build process is invoked. |
| **FR-8** | Image validation enforces max file size and pixel dimensions before processing. | Oversized or malformed PNG/JPG returns 400 without OOM or disk exhaustion. |
| **FR-9** | Server generates a public preview (max width 800px, reduced JPEG quality, tiled diagonal semi-transparent watermark burned into pixels, configurable strength). | `GET /api/components/{id}/preview` returns watermarked image bytes; original image is unreachable via any public endpoint. |
| **FR-10** | *(Retired — GIF previews are out of scope for v1; ID preserved)* | N/A |

### Drops & Scheduling
| ID | Requirement | Acceptance Criterion |
| --- | --- | --- |
| **FR-11** | Scheduled job transitions `UPCOMING` components to `AVAILABLE` when `drop_at <= now`. | Running the drop scheduler flips past-due `UPCOMING` components to `AVAILABLE`; future ones remain `UPCOMING`. |
| **FR-12** | Components whose `drop_at` has passed are treated as `AVAILABLE` lazily even before the scheduled job runs. | Claiming an `UPCOMING` component with `drop_at <= now` succeeds as if `AVAILABLE`. |
| **FR-13** | Default drop schedule is 2 components/day at 20:00 IST (configurable); seed data provides at least 20 components. | Seed/demo mode initializes >= 20 components across `UPCOMING`, `AVAILABLE`, and `ACQUIRED` states. |

### Claim Flow, State Machine, Quota & Idempotency
| ID | Requirement | Acceptance Criterion |
| --- | --- | --- |
| **FR-14** | A `MEMBER` can hold an `AVAILABLE` component for 10 minutes (`HELD`), transitioning component status to `HELD`. | `POST /api/components/{id}/holds` creates a `HELD` claim (`expires_at = now + 10m`) and sets component to `HELD`. |
| **FR-15** | A `MEMBER` can confirm their active `HELD` claim via `PaymentGateway` (mock in v1), transitioning claim to `CONFIRMED` and component to `ACQUIRED`. | `POST /api/claims/{id}/confirm` sets claim `CONFIRMED`, component `ACQUIRED`, creates a `deliveries` record, and returns 200. |
| **FR-16** | A `MEMBER` can cancel their active `HELD` claim (`CANCELLED`), returning component to `AVAILABLE`. | `DELETE /api/claims/{id}` sets claim `CANCELLED` and component `AVAILABLE`. |
| **FR-17** | Expired `HELD` claims transition to `EXPIRED` and return component to `AVAILABLE` via both a 1-minute job and lazy check inside claim transactions. | A `HELD` claim past `expires_at` is released by the expiry job and is also immediately overridden/expired by a new claim attempt. |
| **FR-18** | Invalid claim state transitions and any modification to an `ACQUIRED` component (even by `ADMIN`) are rejected. | Confirming an `EXPIRED`/`CANCELLED` claim or altering an `ACQUIRED` component returns 409. |
| **FR-19** | Rolling 7-day quota limits each user to at most 3 `HELD` + `CONFIRMED` claims and at most 1 active `HELD` claim at a time. | 4th claim in 7 days or 2nd simultaneous `HELD` claim returns 429/409 with `next_slot_opens_at` timestamp. |
| **FR-20** | `POST /api/claims/{id}/confirm` requires `Idempotency-Key` (8–64 chars, 24h TTL); same key + payload replays stored response with `Idempotent-Replay: true`; different payload returns `422 IDEMPOTENCY_KEY_REUSE`; failed confirms roll back. | Repeating confirm with same key returns identical 200 payload + `Idempotent-Replay: true`; reusing key with different claim returns 422; 10 parallel confirms succeed once. |

### Ownership, Delivery & Audit
| ID | Requirement | Acceptance Criterion |
| --- | --- | --- |
| **FR-21** | Public endpoints display `ACQUIRED` components with their watermarked preview and `acquiredBy` (`@handle`, never email or user ID). | `GET /api/components` and `GET /api/components/{id}` return `acquiredBy` only when `ACQUIRED` and never return source URLs or emails. |
| **FR-22** | Only the verified owner can download the source zip via authenticated streaming; non-owners get 403. | `GET /api/components/{id}/download` streams zip for owner (200), returns 403 for other members, and 401 for visitors. |
| **FR-23** | Delivered zip contains `.jsx` files, `README.md`, `LICENSE.txt`, header comments (`license_id`, `owner_id`), version number, and stored SHA-256 hashes; each download writes an audit row. | Unzipping downloaded file verifies all required files and header comments; `downloads` table records `user_id`, `delivery_id`, `downloaded_at`, `ip_address`. |

### AI Features (Spring AI)
| ID | Requirement | Acceptance Criterion |
| --- | --- | --- |
| **FR-24** | Semantic search embeds only `title + tags + description` (never source code) and returns matching public components with similarity scores. | `GET /api/components/search?q=...` returns ranked public components without exposing private source or unpublished data. |
| **FR-25** | Tweak assistant (disableable via config `oneoff.ai.tweak.enabled`) lets an owner submit an instruction on their own `ACQUIRED` component to produce a new private versioned zip. | `POST /api/components/{id}/tweak` succeeds for owner (creating `component_versions` v+1), returns 403 for non-owner, 503/404 when disabled, and validates AI output extensions/size. |
| **FR-26** | Admin upload helper suggests title, tags, and description from admin text input. | `POST /api/admin/ai/suggest-metadata` returns structured suggestions for `ADMIN` and 403 for `MEMBER`. |
| **FR-27** | All AI calls are logged (`ai_usage`: user, purpose, size, latency, outcome), rate-limited per user, and capped by daily token/cost budget. | Exceeding per-user rate limit or daily token cap returns 429; every call writes an `ai_usage` row. |

### Frontend & Observability
| ID | Requirement | Acceptance Criterion |
| --- | --- | --- |
| **FR-28** | UI provides drop feed, component detail, My Components (download + tweak + versions), AI search, auth, admin upload/schedule, and admin quota/usage views with loading/empty/error states, keyboard nav, AA contrast, 390px responsiveness, and reduced-motion support. | Vitest + RTL tests verify key user flows, empty/error states, and accessibility attributes. |
| **FR-29** | API returns consistent RFC 7807 / structured JSON error responses (`code`, `message`, `requestId`, `timestamp`) without stack traces or secrets. | Triggering 400/401/403/404/409/422/429/500 returns standard JSON error body with `requestId`. |

---

## 3. Non-Functional Requirements

| ID | Category | Requirement | Acceptance Criterion |
| --- | --- | --- | --- |
| **NFR-1** | Concurrency Correctness | 100 parallel claims on 1 `AVAILABLE` component result in **exactly 1** `HELD` claim and 99 rejections. | Integration test with 100 threads against PostgreSQL passes 100% of runs. |
| **NFR-2** | Quota & Active-Hold Atomicity | 1 user sending 5 parallel hold requests on 5 `AVAILABLE` components gets **at most 1** active `HELD` claim; rolling 7-day limit caps non-expired `HELD` + `CONFIRMED` at **3**. | Integration test with `users` `SELECT ... FOR UPDATE` passes both active-hold and 3-claim rolling-window assertions. |
| **NFR-3** | Deadlock Freedom & Lock Timeout | All multi-row claim transactions acquire locks in strict order: `users` -> `components` -> `claims` (`FOR UPDATE`, expiry job: `components` -> `claims`), with `SET LOCAL lock_timeout` mapped to 503/409. | Concurrent mixed hold/confirm/cancel/expiry stress test completes with zero unhandled 500s or deadlocks. |
| **NFR-4** | Fail-Fast Config | Application refuses to start if JWT secret, DB password, or required config is missing or uses a placeholder value. | Startup test with missing/placeholder `JWT_SECRET` fails context initialization immediately. |
| **NFR-5** | Rate Limiting | Login, claim, download, and AI endpoints enforce rate limits (returning 429). | Burst requests beyond threshold return 429 with `Retry-After` header. |
| **NFR-6** | Observability | Structured JSON logs include `requestId` (MDC) on every request and never log passwords, tokens, or secrets. | Log output assertion verifies JSON structure, `requestId`, and absence of raw JWTs/secrets. |
| **NFR-7** | Latency | Measured on Docker Desktop (`20 CPUs`, `7.61 GiB` RAM): 100-VU burst claim p95 `140.54–337.24 ms`; 50-VU browse/preview p95 `14.23–14.88 ms` (`8,115–8,377 req/s`); semantic search p95 `< [ADD_METRIC] ms` (M8). | Measured via k6 in M6 (`docs/perf/REPORT.md`). |
| **NFR-8** | CI Determinism | Full backend + frontend + Testcontainers suite runs in GitHub Actions without external LLM API keys (mock `ChatModel` and mock `EmbeddingModel`). | GitHub Actions workflow passes offline from external AI providers. |
