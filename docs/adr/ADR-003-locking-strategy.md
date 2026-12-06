# ADR-003: Component-Level Locking Strategy

## Context
Multiple users can click "Claim" on the same `AVAILABLE` component at the exact same millisecond. Exactly one must succeed.

## Decision
Use **pessimistic row-level locking (`SELECT ... FOR UPDATE`)** in PostgreSQL combined with a **partial unique index** (`UNIQUE (component_id) WHERE state IN ('HELD', 'CONFIRMED')`).

**Mandatory Lock-Order Rule**: Every mutating claim transaction—**`hold`**, **`confirm`**, **`cancel`**—must acquire row locks in strict global order: **`users` row -> `components` row -> `claims` rows (`FOR UPDATE`)**, with `SET LOCAL lock_timeout` per transaction (mapping lock timeouts/deadlocks to `503`/`409`).

| Code Path | Locks Taken in Order | Safe? |
| --- | --- | --- |
| `ClaimService.hold` | `users` -> `components` -> `claims` (`FOR UPDATE`) | Yes |
| `ClaimService.confirm` | `users` -> `components` -> `claims` (`FOR UPDATE`) | Yes |
| `ClaimService.cancel` | `users` -> `components` -> `claims` (`FOR UPDATE`) | Yes |
| `ClaimExpiryScheduler` -> `ClaimService.expireSingleHold` | `components` -> `claims` (`FOR UPDATE`, `REQUIRES_NEW` per component) | Yes (sub-order of global order; never locks `users`) |
| `ComponentService.scheduleComponent` | `components` (JPA save) | Yes (single row) |
| `ComponentService.uploadComponent` | `components` (insert) | Yes (new row) |

**Why Expiry Job Skipping `users` Lock Is Safe**: The expiry job only transitions `HELD -> EXPIRED` (which *frees* quota and active-hold slots rather than consuming them). Because it never acquires a `users` lock, it cannot form a lock-order cycle with `users -> components`. If a concurrent `hold` already locked `users`, `hold` either sees the hold as still `HELD` (conservative rejection) or expires it lazily under its own `users -> components -> claims` locks.

**100-User Test Pool Note**: `ClaimConcurrencyIT` uses a 40-connection Hikari pool, so at most 40 DB transactions run simultaneously while 100 threads contend; rejections are asserted as `COMPONENT_UNAVAILABLE` (409) with `<= 5` `LOCK_CONTENTION` (503) responses.

**Expiry Job Rule**: The scheduled expiry job must NOT run a single bulk `UPDATE` on `claims`, because a bulk `UPDATE` acquires row locks in arbitrary scan order (`claims` before `components`) and can deadlock with `hold`/`confirm`/`cancel`. Instead, it processes expired `HELD` claims one component at a time in separate `REQUIRES_NEW` transactions, locking `components` first, then `claims`, and re-checking expiry under lock.

**External PaymentGateway Tradeoff**: Calling `PaymentGateway` inside `confirm` while holding DB row locks risks holding locks across network I/O. In v1 `MockPaymentGateway` is in-memory and instant; a real payment integration would pre-authorize a payment intent before acquiring row locks or use an outbox/saga pattern.

## Alternatives
1. **Optimistic Locking (`@Version`)** — under high contention (e.g., 100 parallel claims on a hot drop), 99 threads fail with `OptimisticLockException` after doing wasted work and require retry logic.
2. **Distributed Redis Lock (Redlock)** — adds a second stateful system; if Redis expires a lock while a DB transaction is still committing (GC pause), two claims can still race unless the DB also enforces uniqueness.

## Consequences
- **Positive**: Database serializes competing claimers cleanly; partial unique index guarantees correctness even if a code path forgets to lock; strict lock order (`users` -> `components`) prevents deadlocks (`40P01`).
- **Negative**: Competing transactions for the same row wait briefly for the lock; requires careful transaction boundaries (no external HTTP calls inside the lock).

## Interview Defense
I chose pessimistic locking (`SELECT ... FOR UPDATE`) backed by a PostgreSQL partial unique index because hot drops have high contention where optimistic locking causes retry storms. Unlike Redis locks, keeping the lock and the unique constraint in PostgreSQL avoids split-brain failures during GC pauses or network blips. Locking `users` before `components` establishes a global lock order so concurrent cross-component claims can never deadlock.
