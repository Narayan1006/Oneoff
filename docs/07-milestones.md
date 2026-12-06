# OneOff — Milestones & Delivery Plan

## 1. Resume-Ready Scope vs. Cuttable Scope
- **Minimum Resume-Ready Set (Must Ship)**: **M1–M7** (core backend + concurrency proof + delivery/audit), **M10** (React frontend), **M11** (Docker/deploy/demo seed), and **M12** (packaging).
- **Cuttable Scope (Ordered by Cut Priority — Cut First if Time Runs Short)**:
  1. **Admin AI Upload Helper** (part of M9 — lowest user-facing impact).
  2. **AI Tweak Assistant** (M9 — high value, but core platform is complete without it; also disableable via `oneoff.ai.tweak.enabled`).
  3. **AI Semantic Search** (M8 — keep if time permits, cut after M9 if needed).

---

## 2. Milestones

| ID | Scope | Est. Effort | Definition of Done (DoD) |
| --- | --- | --- | --- |
| **M1** | Repo skeleton, Maven/Spring Boot 4.1.3 + Spring AI 2.0.3 + Java 21, Flyway, Docker Compose (`app` + `pgvector`), GitHub Actions CI, RFC 7807 error format, fail-fast secret check | 2–3 days | CI green on empty health check; app fails fast on missing `JWT_SECRET`. |
| **M2** | Auth & Roles (`VISITOR`, `MEMBER`, `ADMIN`), BCrypt/Argon2, JWT access + refresh with `token_type`, seed `ADMIN`, rate limiter on `/login` | 2–3 days | `AuthRoleIT`, `JwtSecurityIT`, `AuthRateLimitIT` pass in CI. |
| **M3** | Admin upload, `ZipValidator` (zip slip/bomb/whitelist), image validation, burned-in watermark processor, private vs public storage | 4–5 days | `ZipValidatorTest`, `ImageValidatorTest`, `PreviewControllerIT` pass in CI. |
| **M4** | Drops & `@Scheduled` job (`UPCOMING` -> `AVAILABLE`), lazy drop check, 20+ demo seed components | 2 days | `DropSchedulerIT` and `DemoSeedIT` pass in CI. |
| **M5** | Claim engine (`HELD`/`CONFIRMED`/`EXPIRED`/`CANCELLED`), `SELECT ... FOR UPDATE` (`users` -> `components` -> `claims`), partial unique index, rolling 7-day quota, `Idempotency-Key`, `PaymentGateway` mock, and full concurrency proof tests (100 parallel holds -> 1; 1 user 5 holds -> 1; mixed stress test) | 4–5 days | `ClaimConcurrencyIT` (all 11 correctness/concurrency tests) passes 100% in CI. |
| **M6** | k6 load test scripts (Scenario 1: 100 VUs; Scenario 2: 50 VUs browse/preview; Scenario 3: 50 VUs mixed + SQL invariants) | 2–3 days | **Done**: 3 runs per scenario recorded in `docs/perf/REPORT.md`, 0 SQL invariant violations. |
| **M7** | Authenticated streaming download, `LICENSE.txt` + header comments + SHA-256, `downloads` audit table, public `"Acquired by @username"` badge | 2–3 days | `DeliveryControllerIT` and `DeliveryServiceTest` pass in CI. |
| **M8** | Spring AI semantic search (`EmbeddingModel` on title/tags/description only, `pgvector` query, mock model in CI) | 2–3 days | `AiSearchIT` passes in CI without API keys. |
| **M9** | Owner-only AI tweak assistant (versioned zip v+1), Admin metadata helper, `ai_usage` logging, daily cap, prompt-injection tests | 3–4 days | `AiTweakControllerIT`, `AiBudgetServiceTest`, `AiSafetyIT` pass in CI. |
| **M10** | React + Tailwind + Vite frontend (all 7 screens, loading/empty/error states, keyboard nav, 390px responsive, reduced-motion, Vitest + RTL) | 5–6 days | Vitest + RTL suite passes in CI (via Docker/Actions). |
| **M11** | Production Dockerfile, full `docker-compose.yml`, demo seed mode, deployment docs | 2 days | `docker compose up --build` boots clean end-to-end. |
| **M12** | Portfolio packaging: README polish, resume bullets, 60-second demo script, interview Q&A | 1–2 days | All `[ADD_METRIC]` placeholders filled from real test runs. |

---

## 3. Resume Bullets (Fill `[ADD_METRIC]` After M6/M11)
- Built **OneOff**, a single-owner UI component drop platform using **Java 21, Spring Boot 4.1, PostgreSQL + pgvector, and React/TypeScript**, guaranteeing **0 double-claims** across **100 concurrent requests** via `SELECT ... FOR UPDATE` and partial unique indexes.
- Engineered an **atomic rolling 7-day quota** and **idempotent confirmation pipeline** (`Idempotency-Key`), achieving `[ADD_METRIC] ms` p95 claim latency under `[ADD_METRIC]` VUs in k6 load tests.
- Hardened untrusted upload and delivery pipelines against **zip slip, zip bombs, and IDOR**, burning tiled watermarks into public previews and streaming licensed zips with SHA-256 integrity hashes and audit logs.
- Integrated **Spring AI** semantic search and an owner-scoped code tweak assistant with prompt-injection delimiters, daily token caps, and deterministic mock-model CI tests (**[ADD_METRIC]%** CI pass rate).

---

## 4. 60-Second Demo Script
1. **(0–15s)** Open Drop Feed as Visitor: show `UPCOMING` countdown, `AVAILABLE` card, and `ACQUIRED by @username` watermarked preview.
2. **(15–30s)** Run AI Semantic Search (`"dark glassmorphic navbar"`) and show ranked results.
3. **(30–45s)** Log in as Member, click **Claim** (10-min hold countdown + `"1 of 3 claims used this week"`), then **Confirm** acquisition.
4. **(45–60s)** Open **My Components**, download the licensed zip (show `LICENSE.txt` + header comment), and run a quick **AI Tweak** to generate `v2`.

---

## 5. Top Interview Q&A
1. **Why `SELECT ... FOR UPDATE` + partial unique index instead of `@Version` or Redis?** -> Hot drops cause `@Version` retry storms; Redis risks split-brain on GC pauses; Postgres row locks + partial index give ACID guarantees in one store, and locking `users` before `components` prevents deadlocks.
2. **How do you stop someone from screenshotting previews?** -> We don't; we state honestly that screenshots can't be prevented. We enforce ownership records, private source storage, burned-in low-res watermarks, and leak traceability.
3. **How do you test Spring AI in CI without paying for API keys?** -> We swap `ChatModel` and `EmbeddingModel` with deterministic `@TestConfiguration` mocks in Testcontainers integration tests, including adversarial prompt-injection cases.
