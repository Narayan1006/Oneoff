# ADR-003: Component-Level Locking Strategy

## Context
Multiple users can click "Claim" on the same `AVAILABLE` component at the exact same millisecond. Exactly one must succeed.

## Decision
Use **pessimistic row-level locking (`SELECT ... FOR UPDATE`)** in PostgreSQL combined with a **partial unique index** (`UNIQUE (component_id) WHERE state IN ('HELD', 'CONFIRMED')`).

**Mandatory Lock-Order Rule**: Every mutating claim transaction—**`claim`**, **`confirm`**, **`cancel`**, and the **expiry job**—must acquire row locks in strict global order: **`users` row first, then `components` row**. Any violation of this order is a bug, verified by a concurrent mixed-operation stress test (`ClaimConcurrencyIT.concurrentClaimConfirmCancelAndExpiryNeverDeadlock`).

## Alternatives
1. **Optimistic Locking (`@Version`)** — under high contention (e.g., 100 parallel claims on a hot drop), 99 threads fail with `OptimisticLockException` after doing wasted work and require retry logic.
2. **Distributed Redis Lock (Redlock)** — adds a second stateful system; if Redis expires a lock while a DB transaction is still committing (GC pause), two claims can still race unless the DB also enforces uniqueness.

## Consequences
- **Positive**: Database serializes competing claimers cleanly; partial unique index guarantees correctness even if a code path forgets to lock; strict lock order (`users` -> `components`) prevents deadlocks (`40P01`).
- **Negative**: Competing transactions for the same row wait briefly for the lock; requires careful transaction boundaries (no external HTTP calls inside the lock).

## Interview Defense
I chose pessimistic locking (`SELECT ... FOR UPDATE`) backed by a PostgreSQL partial unique index because hot drops have high contention where optimistic locking causes retry storms. Unlike Redis locks, keeping the lock and the unique constraint in PostgreSQL avoids split-brain failures during GC pauses or network blips. Locking `users` before `components` establishes a global lock order so concurrent cross-component claims can never deadlock.
