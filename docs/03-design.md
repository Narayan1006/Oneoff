# OneOff — System Design

## 1. Context, Goals & Non-Goals
OneOff is a modular monolith delivering scheduled, single-owner UI components.
- **Goals**: Serializable single-claim correctness under concurrency, atomic rolling 7-day quota, private source/original isolation, burned-in watermarked previews, and safe owner-scoped AI features.
- **Non-Goals**: Real payments, multi-seller uploads, live server-side code execution/rendering, per-viewer watermarks, distributed microservices.

---

## 2. High-Level Architecture (HLD)

```mermaid
flowchart LR
    User["React + Tailwind SPA (Vite)"] -->|HTTPS / JWT| API["Spring Boot Modular Monolith"]
    API -->|"JPA / JDBC + pgvector"| DB[("PostgreSQL + pgvector")]
    API -->|"Read/Write Source Zips & Originals"| PrivStore[("Private Storage (Local/Volume)")]
    API -->|"Write Watermarked Previews"| PubStore[("Public Preview Storage")]
    User -->|"GET /preview"| API
    Sched["Spring Scheduler (Drops & Expiry)"] --> DB
    API -->|"Spring AI (ChatModel / EmbeddingModel)"| LLM["LLM Provider (Mock in CI)"]
```

---

## 3. Low-Level Design (LLD)

### 3.1 Database Schema (PostgreSQL + pgvector)

| Table | Key Columns (PK / FK / Unique / Indexes) | Purpose |
| --- | --- | --- |
| **users** | `id` (PK, UUID), `email` (UNIQUE), `username` (UNIQUE), `handle` (UNIQUE case-insensitive, 3–20 chars), `password_hash`, `role` (`MEMBER`/`ADMIN`), `created_at` | User accounts; row locked during claims for quota atomicity. |
| **components** | `id` (PK, UUID), `title`, `description`, `tags` (TEXT[]), `category`, `status` (`UPCOMING`/`AVAILABLE`/`HELD`/`ACQUIRED`), `drop_at`, `owner_id` (FK -> `users.id`, nullable), `embedding` (`vector(1536)`), `preview_path`, `original_image_path`, `source_zip_path`, `created_at`. Index: `(status, drop_at)`, HNSW/IVFFlat on `embedding`. | Component metadata, public preview refs, private storage paths, and metadata-only embedding. |
| **claims** | `id` (PK, UUID), `component_id` (FK -> `components.id`), `user_id` (FK -> `users.id`), `state` (`HELD`/`CONFIRMED`/`EXPIRED`/`CANCELLED`), `expires_at`, `created_at`, `updated_at`. **Partial Unique Index**: `UNIQUE (component_id) WHERE state IN ('HELD', 'CONFIRMED')`. Index: `(user_id, state, created_at)`. | Enforces one active/terminal claim per component at DB level. |
| **deliveries** | `id` (PK, UUID), `component_id` (FK, UNIQUE), `claim_id` (FK, UNIQUE), `owner_id` (FK), `license_id` (UUID, UNIQUE), `current_version` (INT), `created_at` | Permanent ownership and license record created on confirm. |
| **component_versions** | `id` (PK, UUID), `component_id` (FK), `delivery_id` (FK), `version` (INT), `zip_path`, `file_hashes` (JSONB: path -> SHA-256), `origin` (`ORIGINAL`/`AI_TWEAK`), `created_at`. Unique: `(component_id, version)`. | Tracks original and AI-tweaked zip versions with SHA-256 integrity hashes. |
| **downloads** | `id` (PK, UUID), `user_id` (FK), `delivery_id` (FK), `version` (INT), `ip_address`, `downloaded_at` | Audit trail for every source zip download. |
| **idempotency_keys** | `id` (PK, UUID), `user_id` (FK), `endpoint`, `idem_key`, `request_hash`, `response_status`, `response_body` (JSONB), `created_at`. Unique: `(user_id, endpoint, idem_key)`. | Prevents duplicate confirms on client retries. |
| **ai_usage** | `id` (PK, UUID), `user_id` (FK), `purpose` (`SEARCH`/`TWEAK`/`UPLOAD_HELPER`), `input_chars`, `output_chars`, `tokens_used`, `latency_ms`, `outcome`, `created_at`. Index: `(user_id, created_at)`. | Cost cap enforcement and audit logging for all AI calls. |

### 3.2 Claim State Machine

```mermaid
stateDiagram-v2
    [*] --> HELD : "POST /components/{id}/claim"
    HELD --> CONFIRMED : "POST /claims/{id}/confirm (terminal)"
    HELD --> EXPIRED : "TTL 10m elapsed (job or lazy check)"
    HELD --> CANCELLED : "POST /claims/{id}/cancel"
    CONFIRMED --> [*]
    EXPIRED --> [*]
    CANCELLED --> [*]
```

### 3.3 Package & Layer Layout
- `com.oneoff.api` — REST controllers, DTOs, request/response validation, global `@RestControllerAdvice` error handler.
- `com.oneoff.domain` — JPA entities, enums (`ComponentStatus`, `ClaimState`, `Role`), domain exceptions.
- `com.oneoff.repository` — Spring Data JPA repositories + native `SELECT ... FOR UPDATE` & pgvector queries.
- `com.oneoff.service` — Transactional business logic (`AuthService`, `ComponentService`, `ClaimService`, `QuotaService`, `DeliveryService`, `DropScheduler`).
- `com.oneoff.ai` — `AiSearchService`, `AiTweakService`, `AiUploadHelperService`, `AiBudgetService` (calls `service` layer only).
- `com.oneoff.storage` — `StorageService` (private vs public path isolation), `ZipValidator`, `WatermarkProcessor`.
- `com.oneoff.security` — JWT provider/filter, `SecurityConfig`, in-memory rate limiter.

### 3.4 API Endpoint Table

| Method & Path | Role | Request / Response Summary | Error Codes |
| --- | --- | --- | --- |
| `POST /api/auth/register` | Visitor | Email, username, password -> 201 User | 400, 409 |
| `POST /api/auth/login` | Visitor | Email, password -> Access + Refresh JWT | 401, 429 |
| `POST /api/auth/refresh` | Visitor | Refresh token -> New Access JWT | 401 |
| `GET /api/components` | Visitor | Filter by status/category -> Paginated list | 400 |
| `GET /api/components/search` | Visitor | `?q=...` -> Semantic search results + similarity | 400, 429 |
| `GET /api/components/{id}` | Visitor | Public details (`ownerUsername` if `ACQUIRED`) | 404 |
| `GET /api/components/{id}/preview` | Visitor | Streams watermarked preview image (PNG/JPG) | 404 |
| `POST /api/components/{id}/holds` | Member | Creates 10m `HELD` claim -> Claim DTO | 401, 404, 409, 429, 503 |
| `POST /api/claims/{id}/confirm` | Member | Header `Idempotency-Key` -> `CONFIRMED` + `Idempotent-Replay` | 401, 404, 409, 422, 429, 503 |
| `DELETE /api/claims/{id}` | Member | Cancels own `HELD` claim -> 200 | 401, 404, 409, 503 |
| `GET /api/me/claims` | Member | Current user's claims | 401 |
| `GET /api/me/quota` | Member | `used`, `limit`, `nextSlotOpensAt`, `activeHold` | 401 |
| `GET /api/components/{id}/download` | Owner | Streams licensed zip (optional `?version=`) | 401, 403, 404, 429 |
| `POST /api/components/{id}/tweak` | Owner | Instruction -> New `component_versions` zip | 401, 403, 409, 429 |
| `POST /api/admin/components` | Admin | Multipart upload (zip + PNG/JPG image) | 400, 401, 403 |
| `POST /api/admin/ai/suggest-metadata` | Admin | Text prompt -> Suggested title/tags/description | 401, 403, 429 |
| `GET /api/admin/usage` | Admin | Quota & AI usage stats | 401, 403 |

### 3.5 Claim Transaction, Lock Order & Lazy Expiry
All mutating claim flows (**hold**, **confirm**, **cancel**) acquire row locks in strict global order: **`users` row -> `components` row -> `claims` rows (`FOR UPDATE`)**, with `SET LOCAL lock_timeout` per transaction. The **expiry job** processes one expired `HELD` claim per component in its own `REQUIRES_NEW` transaction locking **`components` -> `claims`**.

**Claim Transaction Steps:**
1. Begin `@Transactional`.
2. **Lock User Row**: `SELECT * FROM users WHERE id = :userId FOR UPDATE` (prevents parallel quota bypass and enforces `users` -> `components` lock order).
3. **Lock Component Row**: `SELECT * FROM components WHERE id = :componentId FOR UPDATE`.
4. **Lazy Drop Check**: If `component.status == UPCOMING` and `component.drop_at <= now`, update `component.status = AVAILABLE`.
5. **Lazy Expiry Before Insert (Partial Unique Index Safety)**: If `component.status == HELD`, fetch the active `HELD` claim for `component_id`. If `claim.expires_at <= now`, **first** update that claim's `state = EXPIRED` (flushing to DB so it leaves the `WHERE state IN ('HELD', 'CONFIRMED')` partial unique index) and set `component.status = AVAILABLE`.
6. **Validate Component State**: If `component.status != AVAILABLE`, throw `409 Conflict`.
7. **Enforce Quota**: Count user's `claims` where `state IN ('HELD', 'CONFIRMED')` and `created_at >= now - 7 days` (reject if `>= 3`), and check active `HELD` count (reject if `>= 1`).
8. **Insert Claim & Update Component**: Insert new `HELD` claim (`expires_at = now + 10m`) and set `component.status = HELD`. Commit.

### 3.6 Idempotency (`POST /api/claims/{id}/confirm`)
- **TTL**: `idempotency_keys` rows expire after **24 hours** (configurable; cleaned up by a daily job).
- **Same Key + Same Payload**: Returns the stored `response_status` and `response_body` without re-running `PaymentGateway` or mutating state.
- **Same Key + Different Payload**: `request_hash` mismatch returns `422 Unprocessable Entity`.
- **Concurrent Requests with Same Key**: Inside the transaction, `INSERT INTO idempotency_keys (...) ON CONFLICT (user_id, endpoint, idem_key) DO NOTHING` (or `SELECT ... FOR UPDATE` on the key row) serializes concurrent duplicates—only the winner executes confirm and writes the response, while the second request reads and replays the committed response (or returns `409` if still in-flight).

### 3.7 Upload Pipeline (Admin)
1. Validate multipart payload: `zip`, `screenshot` (PNG/JPG), metadata fields.
2. **Zip Validation**: Stream entries in memory/temp; reject if compressed/uncompressed size, entry count, or compression ratio exceeds limits; reject absolute paths, `..` traversal, symlinks, `node_modules`, or extensions outside `.jsx .js .css .json .md .txt`.
3. **Image Validation**: Check magic bytes, file size, and pixel dimensions before decoding full bitmaps.
4. **Preview Generation**: Resize screenshot to max width 800px, reduce JPEG quality, and burn tiled diagonal watermark into pixels (using configured strength).
5. **Persist**: Store original zip and original image in **private storage**; store processed preview in **public preview storage**.
6. **Embed**: Call `EmbeddingModel` on `title + tags + description` only; save `components` and `component_versions` (v1) in DB.

---

## 4. Alternatives Considered

| Choice | Alternative Rejected | Why Rejected |
| --- | --- | --- |
| Modular Monolith | Microservices | Adds network hops, distributed transaction complexity, and ops overhead for a single developer. |
| Row Lock + Partial Index | Redis-only locking | Split-brain risk between Redis TTL and DB state; Postgres is already our source of truth. |
| Image Previews | Live iframe / sandboxed preview | Executing untrusted/AI JS creates XSS, SSRF, and RCE risks; headless browsers add heavy ops cost. |
| Burned-in Watermark | CSS/HTML overlay | Trivially removed in browser DevTools (`display: none`). |
| Authenticated Streaming | Short-lived signed URLs | Requires object storage (S3/MinIO) and allows brief link sharing; streaming enforces auth + audit per request. |

---

## 5. Risks & Open Questions
- **Single-instance scheduler & rate limiter**: In-memory rate limiting and `@Scheduled` jobs do not coordinate across multiple instances (documented limitation; production path is Redis + ShedLock).
- **LLM API latency/cost**: Tweak requests could hang or spike cost; mitigate with strict timeouts, token caps, and `ai_usage` daily limits (tweak can also be disabled via `oneoff.ai.tweak.enabled=false`).
