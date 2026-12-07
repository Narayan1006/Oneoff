# OneOff

> **Portfolio Demo Notice**: While hosted on Azure for Students, OneOff runs as a free portfolio demonstration with simulated payment authorization (`MockPaymentGateway`) and no real financial transactions.

[![CI](https://img.shields.io/badge/CI-pending-lightgrey)](#) <!-- [ADD_BADGE: GitHub Actions CI] -->
[![Live Demo](https://img.shields.io/badge/Demo-pending-lightgrey)](#) <!-- [ADD_LINK: Live Demo URL] -->

OneOff is a scheduled UI component drop platform where AI-generated React + Tailwind components are released on a daily schedule and each component can be acquired by **exactly one user**. Public visitors browse watermarked low-resolution image previews, while verified owners download the licensed source zip and can generate private AI-tweaked versions.

---

## Architecture

```mermaid
flowchart LR
    SPA["React + Tailwind SPA"] -->|HTTPS / JWT| API["Spring Boot Modular Monolith"]
    API -->|"JPA + pgvector"| DB[("PostgreSQL + pgvector")]
    API -->|"Private Zips & Originals"| Priv[("Private Storage")]
    API -->|"Watermarked Previews"| Pub[("Public Preview Storage")]
    API -->|"Spring AI"| LLM["LLM Provider (Mock in CI)"]
```

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Frontend** | React, TypeScript, Tailwind CSS, Vite, Vitest + React Testing Library |
| **Backend** | Java 21 LTS, Spring Boot 4.1.3, Spring Security (JWT), Spring Data JPA, Flyway, Spring Scheduling, Spring AI 2.0.3 |
| **Database** | PostgreSQL + `pgvector` |
| **Testing & CI** | JUnit 5, Testcontainers, Mock `ChatModel`/`EmbeddingModel`, k6, Docker Compose, GitHub Actions |

---

## How Correctness Is Guaranteed
- **Single-Claim Guarantee**: Claim transactions lock `users` then `components` (`SELECT ... FOR UPDATE`), backed by a PostgreSQL partial unique index `UNIQUE (component_id) WHERE state IN ('HELD', 'CONFIRMED')`.
- **Atomic Rolling 7-Day Quota**: Locking the `users` row before counting prevents parallel requests across different components from exceeding the 3-claim / 1-active-hold limit.
- **Idempotent Confirmation**: `Idempotency-Key` headers prevent duplicate confirms on retries and reject payload mismatches with `422`.
- **Lazy + Scheduled State Transitions**: Both `@Scheduled` jobs and inline timestamp checks enforce drop releases (`drop_at`) and 10-minute hold expirations (`expires_at`).
- **Untrusted Input & AI Safety**: Uploads reject zip slip, zip bombs, symlinks, and executables; uploaded code is never executed server-side; AI tools run strictly through the authenticated service layer.

---

## Honesty Rule & Known Limitations
- **Copying vs. Ownership**: OneOff **does not claim to prevent copying**. Screenshots of previews cannot be technically prevented, and once an owner downloads a source zip, no technical control prevents them from sharing the files. We enforce ownership records, a one-claim-only guarantee, strict access control on source code (`404` for non-owners/non-owner admins/`HELD`-only users), watermarked low-resolution previews, and leak traceability (`LICENSE.txt`, header comments, SHA-256 hashes, download audit logs, and admin `/api/admin/deliveries/lookup`).
- **Third-Party LLM Data Notice**: For the optional tweak assistant (`oneoff.ai.tweak.enabled`), the owner's component source code is sent to the configured third-party LLM provider.
- **Single-Instance Limiter & Scheduler**: In v1, the in-memory rate limiter (on login, register, claim, download, and AI) and `@Scheduled` jobs run per-process and would be replaced by Redis + ShedLock in a multi-instance production deployment.
- **Local Load-Test & E2E Caveats**: The k6 results in [docs/perf/REPORT.md](file:///c:/projects/Oneoff/Oneoff/docs/perf/REPORT.md) (recorded on 2026-12-06 on Docker Desktop `29.8.1`, `20 CPUs`, `7.61 GiB` RAM, `grafana/k6:2.4.0`, commit `e1c301f`) ran with k6 and the app/PostgreSQL sharing the same local machine; they are **not production capacity claims**. In Scenario 3 (50 VUs, 2 minutes, 4,000 seeded users, 75% cancel / 15% confirm / 10% abandon mix with 15% hot-component contention and 50/s replenishment), workload throughput on this machine was `322.3–337.7 req/s` (`p95 10.70–12.78 ms`) with `65.5%–69.9%` productive claim operations and `0` SQL invariant violations; Scenario 1 (100-VU burst) had `1` winner and `99` `409`s (`p95 140.54–337.24 ms`); Scenario 2 (50-VU read load) had `8,115–8,377 req/s` workload throughput on this machine (`p95 14.23–14.88 ms`). The Playwright E2E suite ([e2e/smoke.mjs](file:///c:/projects/Oneoff/Oneoff/e2e/smoke.mjs)) runs against the dedicated `e2e` profile (`SPRING_PROFILES_ACTIVE=e2e`, `E2E_ENABLED=true`) with normal rate limits, a 60s hold TTL, and 12 seeded demo components.

---

## Local Java 21 Build Note
- CI builds with **Eclipse Temurin Java 21** (`.github/workflows/ci.yml`).
- Locally, `backend/pom.xml` sets `<java.version>21</java.version>` (compiling with `--release 21`), and `docker compose up --build` uses `maven:3.9.9-eclipse-temurin-21` so the build runs on Java 21 even if the host has a newer JDK installed. To run Maven directly on the host with Java 21, point `JAVA_HOME` to a JDK 21 installation.

## Documentation
- [PRD](file:///c:/projects/Oneoff/Oneoff/docs/01-prd.md)
- [Requirements & Glossary](file:///c:/projects/Oneoff/Oneoff/docs/02-requirements.md)
- [System Design](file:///c:/projects/Oneoff/Oneoff/docs/03-design.md)
- [Threat Model](file:///c:/projects/Oneoff/Oneoff/docs/05-threat-model.md)
- [AI Safety](file:///c:/projects/Oneoff/Oneoff/docs/AI_SAFETY.md)
- [Test Plan](file:///c:/projects/Oneoff/Oneoff/docs/06-test-plan.md)
- [Milestones & Interview Prep](file:///c:/projects/Oneoff/Oneoff/docs/07-milestones.md)
- [ADRs](file:///c:/projects/Oneoff/Oneoff/docs/adr/ADR-001-modular-monolith.md)
- [OpenAPI Spec](file:///c:/projects/Oneoff/Oneoff/docs/openapi.yaml)
- [Engineering Notes](file:///c:/projects/Oneoff/Oneoff/docs/NOTES.md)
