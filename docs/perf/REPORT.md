# OneOff — Milestone 6 Performance Report

- **Date**: 2026-12-06
- **App Git Commit**: `f0b03c3` (Scenario 3 script updated in follow-up commit)
- **Environment**: Docker Desktop `29.8.1` (`20 CPUs`, `7.61 GiB` / `8,172,437,504 B` RAM allocated to Docker)
- **Versions**: Java `21` (Temurin JRE), Spring Boot `4.1.3`, PostgreSQL `16.15` (`pgvector/pgvector:pg16`), `grafana/k6:2.4.0` (`k6 v2.4.0`)
- **Profile**: `SPRING_PROFILES_ACTIVE=loadtest`, `LOADTEST_ENABLED=true` (test-only; raises rate limits and seeds 100 users + 100 components with 5s hold TTL and 1s expiry job interval for Scenario 3)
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

## Scenario 3: Mixed Contention (50 VUs, 2 Minutes, Live `AVAILABLE` Pool + 20% Hot Contention) + SQL Invariant Check
*Raw JSONs: `docs/perf/raw/scenario3-run1.json` .. `run3.json`*
Each VU refreshes `GET /api/components?status=AVAILABLE&size=50` per iteration, picks a random `AVAILABLE` component 80% of the time and one of the top 3 hot components 20% of the time, while a background replenisher adds 25 `AVAILABLE` components every 2s (5s hold TTL, 1s expiry job). Across all 3 runs, `COMPONENT_UNAVAILABLE` dropped from 99.9% to `<0.6%` of requests and 1,306–1,331 `AVAILABLE` components remained at the end; `CONFIRMED` capped at 294 across the 100 seeded users (whose 3-claim rolling 7-day quota then triggered `QUOTA_EXCEEDED`).

| Run | Holds (`201`) | Confirms (`200`) | Cancels (`200`) | Expiries (SQL) | Final `ACQUIRED` / `AVAILABLE` | `409 COMPONENT_UNAVAILABLE` | `409 ACTIVE_HOLD_EXISTS` | `409 QUOTA_EXCEEDED` | `503` / `429` | Workload Throughput (this machine) | p50 | p95 | SQL Invariants |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Run 1 | 1,538 | 294 | 1,084 | 160 | 294 / 1,331 | 1,210 | 3,760 | 89,917 | 0 / 0 | 1,606.0 req/s | 2.86 ms | 8.57 ms | **0 violations** |
| Run 2 | 1,413 | 294 | 963 | 156 | 294 / 1,331 | 1,014 | 3,367 | 86,732 | 0 / 0 | 1,532.8 req/s | 3.40 ms | 11.08 ms | **0 violations** |
| Run 3 | 1,409 | 294 | 966 | 149 | 294 / 1,306 | 982 | 3,103 | 90,804 | 0 / 0 | 1,601.5 req/s | 2.93 ms | 7.38 ms | **0 violations** |

---

## Optimization Decision
No bottleneck required intervention: read load sustained `~8,115–8,377 req/s` workload throughput on this machine at `14.23–14.88 ms` p95 with `0.000%` errors, and mixed contention had `0` `503` lock timeouts and `0` SQL invariant violations across all 3 runs. Adding `ETag` / `Cache-Control` on `/api/components/{id}/preview` was evaluated and deferred as unnecessary for this workload.
