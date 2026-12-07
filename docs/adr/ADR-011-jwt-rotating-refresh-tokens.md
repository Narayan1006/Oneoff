# ADR-011: JWT with Hashed Rotating Refresh Tokens

## Context
OneOff needs stateless API authentication for a React SPA while still supporting secure session revocation, logout, and stolen-token detection.

## Decision
Issue **short-lived JWT access tokens (15 minutes)** with an explicit `type: "ACCESS"` claim (kept strictly in JS memory), paired with **long-lived refresh tokens (7 days, `type: "REFRESH"`)** delivered exclusively in an `HttpOnly; SameSite=Strict; Path=/api/auth` cookie (`oneoff_refresh`, `Secure` enforced in `prod` per `ADR-014`) whose SHA-256 hashes are stored in PostgreSQL (`refresh_tokens`). Refresh tokens **rotate on every use**, are revoked on logout, and reuse of an already-rotated token revokes all active refresh tokens for that user.

## Alternatives
1. **Server-Side Sessions (Cookie + Session Store)** — trivial revocation, but requires sticky/shared session state (Redis) and CSRF protection across SPA/API origins.
2. **Long-Lived Stateless JWTs (No Refresh Rotation)** — cannot revoke a leaked token before expiry and offers no reuse detection.

## Consequences
- **Positive**: Stateless access-token verification on normal API calls, strict `type` separation, `HS256` signature verification (`Jwts.parser().verifyWith(SecretKey)` rejects `alg: none` and algorithm switching), `SELECT ... FOR UPDATE` on refresh token rows so parallel refresh calls serialize cleanly, immediate refresh revocation on logout, and Argon2id (`19 MiB, 2 iterations, 1 parallelism`) matching OWASP's minimum baseline.
- **Rate Limiting Tradeoff**: Login applies both a per-IP limit (honoring `X-Forwarded-For` **only** when `remoteAddr` is in `TRUSTED_PROXIES`) and a short sliding-window per-email throttle (`5 req / 60s`, returning `429` + `Retry-After`) instead of permanent account lockout, preventing an attacker from permanently locking out a victim while still slowing credential stuffing. `RateLimitService` bounds memory with a `max-keys` cap (`10,000` default) and evicts expired buckets.
- **Negative / Known Tradeoff**: Refresh and logout require a PostgreSQL lookup/update; **logout revokes refresh tokens immediately, but an already-issued access token remains valid until it expires (up to 15 minutes)**.

## Interview Defense
I chose short-lived 15-minute JWT access tokens paired with SHA-256 hashed, rotating refresh tokens in PostgreSQL so normal API calls stay stateless while still giving us real revocation and logout. Storing only the hash means a database dump cannot be used to mint sessions, and enforcing an explicit `type` claim prevents a refresh token from ever being used as an access token. If an already-rotated refresh token is replayed, we detect the reuse and immediately revoke all active refresh tokens for that user.
