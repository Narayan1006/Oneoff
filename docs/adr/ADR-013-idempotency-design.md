# ADR-013: Idempotent Claim Confirmation Design

## Context
Network retries or double-clicks on `POST /api/claims/{id}/confirm` must not charge twice, fail confusingly after already succeeding, or corrupt claim state.

## Decision
Require an `Idempotency-Key` header (`8–64` chars, `[a-zA-Z0-9_-]+`) on `POST /api/claims/{id}/confirm`. Store `(user_id, endpoint, idem_key, request_hash, response_status, response_body, expires_at)` in `idempotency_keys` **inside the same transaction after acquiring the `users` row lock**:
- **Same key + same `request_hash`**: Return the stored response with `Idempotent-Replay: true` header without re-calling `PaymentGateway`.
- **Same key + different `request_hash`**: Return `422` (`IDEMPOTENCY_KEY_REUSE`).
- **Failed confirm**: Transaction rolls back, so no `idempotency_keys` row is saved and the client can safely retry.
- **TTL**: Rows expire after 24 hours and are cleaned up by a scheduled job.

## Alternatives
1. **In-Memory / Redis Idempotency Cache** — risks split-brain if Redis evicts a key or crashes before DB commit.
2. **Client-Side Disable Button Only** — does not protect against network timeouts/retries or concurrent API calls.

## Consequences
- **Positive**: Atomic with the claim confirmation and `users` row lock (`SELECT ... FOR UPDATE` serializes 10 parallel retries from the same user); zero duplicate `PaymentGateway` calls.
- **Negative**: `idempotency_keys` table grows with confirms (mitigated by 24h TTL cleanup).

## Interview Defense
We store idempotency keys in PostgreSQL inside the exact same transaction as the claim confirmation, right after locking the `users` row with `SELECT ... FOR UPDATE`. That serializes parallel retries from the same user so the first request confirms and saves the response, and the remaining retries replay that exact response with an `Idempotent-Replay: true` header. Because failed confirms roll back the transaction, only successful confirms are persisted, and reusing the same key on a different claim returns `422`.
