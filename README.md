# OneOff

> **Portfolio Demo Notice**: While hosted on Azure for Students, OneOff runs as a free portfolio demonstration with simulated payment authorization (`MockPaymentGateway`) and no real financial transactions.

[![CI](https://github.com/Narayan1006/Oneoff/actions/workflows/ci.yml/badge.svg)](https://github.com/Narayan1006/Oneoff/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/Demo-oneoff.narayan06.me-8f2638)](https://oneoff.narayan06.me)

OneOff is a scheduled UI component drop platform where React + Tailwind components are released on a daily schedule and each component can be acquired by **exactly one user**. Public visitors browse watermarked low-resolution image previews (`UPCOMING` previews stay hidden until `dropAt`), while verified owners download the licensed source archive.

---

## Architecture

```mermaid
flowchart LR
    Browser["Browser (React + Tailwind SPA)"] -->|HTTPS| Caddy["Caddy Reverse Proxy (TLS + Security Headers)"]
    Caddy -->|Static SPA| SPA["/srv/www"]
    Caddy -->|"/api/*"| API["Spring Boot Modular Monolith"]
    API -->|"JPA + Flyway + pgvector"| DB[("PostgreSQL 16 + pgvector")]
    API -->|"Private Zips, Originals, Deliveries"| Priv[("Private Storage (/data)")]
    API -->|"Watermarked Previews via API"| Pub[("Public Preview Storage")]
```

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Frontend** | React, TypeScript, Tailwind CSS, Vite, Vitest + React Testing Library |
| **Backend** | Java 21 LTS, Spring Boot 4.1.3, Spring Security (JWT + `HttpOnly` refresh cookie), Spring Data JPA, Flyway, Spring Scheduling |
| **Database** | PostgreSQL 16 + `pgvector` |
| **Proxy & Deploy** | Caddy 2.9 (automatic HTTPS, CSP, HSTS), Docker Compose, Ubuntu 24.04 LTS |
| **Testing & CI** | JUnit 5, Testcontainers, Playwright + axe-core, k6, GitHub Actions |

---

## How Correctness Is Guaranteed
- **Single-Claim Guarantee**: Claim transactions lock `users` then `components` (`SELECT ... FOR UPDATE`), backed by a PostgreSQL partial unique index `UNIQUE (component_id) WHERE state IN ('HELD', 'CONFIRMED')`.
- **Atomic Rolling 7-Day Quota**: Locking the `users` row before counting prevents parallel requests across different components from exceeding the 3-claim / 1-active-hold limit.
- **Idempotent Confirmation**: `Idempotency-Key` headers prevent duplicate confirms on retries and reject payload mismatches with `422`.
- **Lazy + Scheduled State Transitions**: Both `@Scheduled` jobs and inline `Clock`-based checks enforce drop releases (`drop_at`), pre-drop `UPCOMING` preview confidentiality, and 10-minute hold expirations (`expires_at`).
- **Untrusted Input & Auth Safety**: Uploads reject zip slip, zip bombs, symlinks, and executables; refresh tokens rotate in `HttpOnly; Secure; SameSite=Strict` cookies with custom-header + Origin CSRF defense.

---

## Quick Start

### Local Development (`web` profile)
```bash
cp .env.example .env
# Generate strong POSTGRES_PASSWORD, JWT_SECRET, and ADMIN_PASSWORD in .env
docker compose --profile web up -d --build
```
- App: `http://localhost:5173`
- API Health: `http://localhost:8080/api/health`

### Production Deployment
See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the full single-VM Ubuntu 24.04 + Caddy + Docker Compose + Azure runbook, and [docs/ADMIN_GUIDE.md](docs/ADMIN_GUIDE.md) for daily publishing and operator commands.

---

## Honesty Rule & Known Limitations
- **Copying vs. Ownership**: OneOff **does not claim to prevent copying**. Screenshots of previews cannot be technically prevented, and once an owner downloads a source zip, no technical control prevents them from sharing the files. We enforce ownership records, a one-claim-only guarantee, strict access control on source code (`404` for non-owners/non-owner admins/`HELD`-only users), watermarked low-resolution previews, and leak traceability (`LICENSE.txt`, header comments, SHA-256 hashes, download audit logs, and admin `/api/admin/deliveries/lookup`).
- **Single-Instance Limiter & Scheduler**: In v1, the in-memory rate limiter (on login, register, claim, and download) and `@Scheduled` jobs run per-process and would be replaced by Redis + ShedLock in a multi-instance deployment.
- **Local Load-Test Caveats**: The k6 results in [docs/perf/REPORT.md](docs/perf/REPORT.md) ran with k6 and the app/PostgreSQL sharing the same local machine (`20 CPUs`, `7.61 GiB` RAM, `grafana/k6:2.4.0`); they are **not production capacity claims**.

---

## Documentation
- [Production Deployment Runbook (Azure + Caddy)](docs/DEPLOYMENT.md)
- [Admin Publishing & Operator Guide](docs/ADMIN_GUIDE.md)
- [System Design](docs/03-design.md)
- [Threat Model](docs/05-threat-model.md)
- [AI Safety](docs/AI_SAFETY.md)
- [Test Plan](docs/06-test-plan.md)
- [Performance Report (k6)](docs/perf/REPORT.md)
- [Architecture Decision Records](docs/adr/ADR-001-modular-monolith.md)
- [OpenAPI Spec](docs/openapi.yaml)
