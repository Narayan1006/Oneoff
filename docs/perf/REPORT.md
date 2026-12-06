# OneOff — Milestone 6 Performance Report

- **Date**: 2026-12-06
- **App Git Commit**: `4d808f3020d4135f66498b42b14d09f2a657d380` (base M6 commit; Scenario 3 scripts updated in follow-up commit)
- **Environment**: Docker Desktop `29.8.1` (`20 CPUs`, `7.61 GiB` / `8,172,437,504 B` RAM allocated to Docker)
- **Versions**: Java `21` (Temurin JRE), Spring Boot `4.1.3`, PostgreSQL `16.15` (`pgvector/pgvector:pg16`), `grafana/k6:2.4.0` (`k6 v2.4.0`)
- **Profile**: `SPRING_PROFILES_ACTIVE=loadtest`, `LOADTEST_ENABLED=true` (test-only; raises rate limits and seeds 100 users + 100 components with 5s hold TTL and 1s expiry job interval for Scenario 3)
- **Measurement Caveat**: k6 and the backend/PostgreSQL containers shared the same local Windows/Docker host. These are **local reproducibility and correctness measurements**, not production capacity claims.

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

| Run | Total Requests | Throughput | Error Rate | p50 | p95 | Max |
| --- | --- | --- | --- | --- | --- | --- |
| Run 1 | 974,061 | 8,115.0 req/s | 0.000% | 4.71 ms | 14.88 ms | 148.93 ms |
| Run 2 | 1,005,277 | 8,377.0 req/s | 0.000% | 4.61 ms | 14.23 ms | 115.19 ms |
| Run 3 | 981,219 | 8,176.4 req/s | 0.000% | 4.75 ms | 14.54 ms | 162.29 ms |

---

## Scenario 3: Mixed Contention (50 VUs, 2 Minutes, Replenished Pool + 5s Hold TTL) + SQL Invariant Check
*Raw JSONs: `docs/perf/raw/scenario3-run1.json` .. `run3.json`*
To ensure contention remained meaningful for the entire 2-minute window instead of exhausting all `AVAILABLE` components early, Scenario 3 seeds 100 components with a 5s hold TTL (`1s` expiry interval) and runs a concurrent `replenisher` (`POST /api/loadtest/replenish`, +25 `AVAILABLE` components every 5s). All 3 runs ended with **660–685 `AVAILABLE` components** remaining (`100%` of the 2-minute window had active claimable inventory).

| Run | Holds (`201`) | Confirms (`200`) | Cancels (`200`) | Expiries (SQL) | Final `ACQUIRED` / `AVAILABLE` | `409 COMPONENT_UNAVAILABLE` | `409 ACTIVE_HOLD_EXISTS` | `409 QUOTA_EXCEEDED` | `503` / `429` | Throughput | p50 | p95 | SQL Invariants |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Run 1 | 267 | 40 | 211 | 16 | 40 / 685 | 827,827 | 39 | 4 | 0 / 0 | 6,728.0 req/s | 5.71 ms | 16.62 ms | **0 violations** |
| Run 2 | 302 | 40 | 244 | 18 | 40 / 685 | 820,908 | 43 | 0 | 0 / 0 | 6,662.1 req/s | 5.81 ms | 16.60 ms | **0 violations** |
| Run 3 | 493 | 40 | 405 | 48 | 40 / 660 | 763,905 | 230 | 15 | 0 / 0 | 6,220.2 req/s | 6.00 ms | 18.61 ms | **0 violations** |

---

## Optimization Decision
No bottleneck required intervention: read load sustained `~8,115–8,377 req/s` at `14.23–14.88 ms` p95 with `0.000%` errors, and mixed contention with continuous replenishment had `0` `503` lock timeouts and `0` SQL invariant violations across all 3 runs. Adding `ETag` / `Cache-Control` on `/api/components/{id}/preview` was evaluated and deferred as unnecessary at this throughput.
