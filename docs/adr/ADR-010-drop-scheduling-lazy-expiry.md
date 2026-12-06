# ADR-010: Drop Scheduling with Lazy Expiry

## Context
Components transition `UPCOMING -> AVAILABLE` at `drop_at`, and `HELD` claims expire after 10 minutes (`HELD -> EXPIRED`), returning the component to `AVAILABLE`.

## Decision
Combine **Spring `@Scheduled` background jobs** (`DropScheduler`, configurable interval default 30s, running an idempotent bulk `UPDATE components SET status = 'AVAILABLE' WHERE status = 'UPCOMING' AND drop_at IS NOT NULL AND drop_at <= :now`) with **lazy inline evaluation** in `Component.effectiveStatus(now)` (reused by reads, filtered list queries, and future claim transactions). All time reads use an injected `java.time.Clock` (UTC).

## Alternatives
1. **Scheduled Job Only** — if a job runs every 60 seconds, a component could remain unclaimable for up to 59 seconds after `drop_at` or after a hold's 10-minute TTL expires.
2. **External Job Queue / Redis Keyspace Notifications** — adds RabbitMQ/Redis/Quartz infrastructure for two simple timestamp comparisons.

## Consequences
- **Positive**: Exact second-level accuracy at `drop_at` and `expires_at` even if the scheduler is delayed or paused; zero extra infrastructure beyond Spring Scheduling.
- **Negative**: In-process `@Scheduled` runs per instance (in a multi-instance deployment, would require ShedLock or a DB-leased lock; documented as a known v1 limitation).

## Interview Defense
Relying only on a 1-minute cron job means a user clicking Claim at 20:00:05 might get rejected just because the scheduler hasn't ticked yet. By pairing the `@Scheduled` cleanup job with a lazy timestamp check inside the `SELECT ... FOR UPDATE` claim transaction, the system is accurate to the millisecond even if the background job lags. It gives us exactness without needing Redis keyspace events or a distributed job queue in v1.
