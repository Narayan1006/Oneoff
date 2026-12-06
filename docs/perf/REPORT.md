# OneOff — Milestone 6 Performance Report

- **Date**: 2026-12-06
- **App Git Commit**: `e1c301f` (Scenario 3 script & `loadtest` seeder updated in follow-up commit)
- **Environment**: Docker Desktop `29.8.1` (`20 CPUs`, `7.61 GiB` / `8,172,437,504 B` RAM allocated to Docker)
- **Versions**: Java `21` (Temurin JRE), Spring Boot `4.1.3`, PostgreSQL `16.15` (`pgvector/pgvector:pg16`), `grafana/k6:2.4.0` (`k6 v2.4.0`)
- **Profile**: `SPRING_PROFILES_ACTIVE=loadtest`, `LOADTEST_ENABLED=true` (test-only; raises rate limits and seeds 4,000 users + 200 initial components with 5s hold TTL and 1s expiry job interval for Scenario 3)
- **Measurement Caveat**: k6 and the backend/PostgreSQL containers shared the same local Windows/Docker host. All req/s figures below represent **the throughput of this workload on this machine**, not production capacity claims.

---

## Commands Executed
```powershell
docker compose up --build -d postgres backend
docker compose --profile perf run --rm -e RUN_NAME=scenario1-run1 k6 /scripts/scenario1-burst.js
docker compose --profile perf run --rm -e RUN_NAME=scenario2-run1 k6 /scripts/scenario2-read.js
docker compose --profile perf run --rm -e RUN_NAME=scenario3-run1 k6 /scripts/scenario3-mixed.js
Get-Content perf\check-invariants.sql -Raw | docker exec -i oneoff-postgres-1 psql -v ON_ERROR_STOP=1 -U oneoff -d oneoff
```

---

## Scenario 1: 100-VU Burst on 1 Component
*Raw JSONs: `docs/perf/raw/scenario1-run1.json` .. `run3.json`*

| Run | 201 (Success) | 409 (Business Conflict) | 503 (Lock Contention) | 429 | p50 | p95 | Max |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Run 1 | **1** | 99 | 0 | 0 | 137.76 ms | 337.24 ms | 488.66 ms |
| Run 2 | **1** | 99 | 0 | 0 | 66.63 ms | 147.63 ms | 251.87 ms |
| Run 3 | **1** | 99 | 0 | 0 | 56.68 ms | 140.54 ms | 187.47 ms |

---

## Scenario 2: Read Load (50 VUs, 2 Minutes on List + Preview)
*Raw JSONs: `docs/perf/raw/scenario2-run1.json` .. `run3.json` (k6 default `summaryTrendStats` reports `p50`, `p95`, `max`; `p99` not emitted by default)*

| Run | Total Requests | Workload Throughput (this machine) | Error Rate | p50 | p95 | Max |
| --- | --- | --- | --- | --- | --- | --- |
| Run 1 | 974,061 | 8,115.0 req/s | 0.000% | 4.71 ms | 14.88 ms | 148.93 ms |
| Run 2 | 1,005,277 | 8,377.0 req/s | 0.000% | 4.61 ms | 14.23 ms | 115.19 ms |
| Run 3 | 981,219 | 8,176.4 req/s | 0.000% | 4.75 ms | 14.54 ms | 162.29 ms |

---

## Scenario 3: Mixed Contention (50 VUs, 2 Minutes, 4,000 Users, Live Pool + 15% Hot Contention) + SQL Invariant Check
*Raw JSONs: `docs/perf/raw/scenario3-run1.json` .. `run3.json`*
Each VU refreshes `GET /api/components?status=AVAILABLE&size=50` every 5 iterations (and removes contended/acquired items from its local cache), selects a random `AVAILABLE` component 85% of the time and one of the top 2 hot components 15% of the time, rotates across 4,000 seeded users (`loaduser0..3999`), and sleeps 250ms per iteration while a background replenisher adds 50 `AVAILABLE` components every 1s (5s hold TTL, 1s expiry job). Productive claim operations (`201` holds + `200` confirms + `200` cancels) accounted for **65.5%–69.9%** of all HTTP requests across all 3 runs, with `3,865–4,102` `AVAILABLE` components remaining at the end.

| Run | Holds (`201`) | Confirms (`200`) | Cancels (`200`) | Expiries (SQL) | % Productive | Final `ACQUIRED` / `AVAILABLE` / `HELD` | `409 COMPONENT_UNAVAILABLE` | `409 ACTIVE_HOLD_EXISTS` | `409 QUOTA_EXCEEDED` | `503` / `429` | Workload Throughput (this machine) | p50 | p95 | SQL Invariants |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Run 1 | 15,108 | 2,284 | 11,321 | 1,452 | **69.9%** (28,713 / 41,086) | 2,284 / 3,865 / 51 | 7,599 | 15 | 57 | 0 / 0 | 337.7 req/s | 4.77 ms | 12.56 ms | **0 violations** |
| Run 2 | 14,505 | 2,209 | 10,860 | 1,383 | **67.4%** (27,574 / 40,912) | 2,209 / 3,988 / 53 | 8,484 | 23 | 59 | 0 / 0 | 325.5 req/s | 4.50 ms | 10.70 ms | **0 violations** |
| Run 3 | 13,838 | 2,102 | 10,389 | 1,301 | **65.5%** (26,329 / 40,225) | 2,102 / 4,102 / 46 | 9,119 | 18 | 30 | 0 / 0 | 322.3 req/s | 4.74 ms | 12.78 ms | **0 violations** |

---

## Optimization Decision
No bottleneck required intervention: read load sustained `~8,115–8,377 req/s` workload throughput on this machine at `14.23–14.88 ms` p95 with `0.000%` errors, and mixed contention sustained `65.5%–69.9%` productive claim operations with `0` `503` lock timeouts and `0` SQL invariant violations across all 3 runs. Adding `ETag` / `Cache-Control` on `/api/components/{id}/preview` was evaluated and deferred as unnecessary for this workload.
