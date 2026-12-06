# ADR-011: JWT with Hashed Rotating Refresh Tokens

## Context
OneOff needs stateless API authentication for a React SPA while still supporting secure session revocation, logout, and stolen-token detection.

## Decision
Issue **short-lived JWT access tokens (15 minutes)** with an explicit `type: "ACCESS"` claim, paired with **long-lived refresh tokens (7 days, `type: "REFRESH"`)** whose SHA-256 hashes are stored in PostgreSQL (`refresh_tokens`). Refresh tokens **rotate on every use**, are revoked on logout, and reuse of an already-rotated token revokes all active refresh tokens for that user.

## Alternatives
1. **Server-Side Sessions (Cookie + Session Store)** — trivial revocation, but requires sticky/shared session state (Redis) and CSRF protection across SPA/API origins.
2. **Long-Lived Stateless JWTs (No Refresh Rotation)** — cannot revoke a leaked token before expiry and offers no reuse detection.

## Consequences
- **Positive**: Stateless access-token verification on normal API calls, strict `type` separation, immediate revocation on logout, and automatic family/user revocation on refresh-token reuse.
- **Negative**: Refresh and logout require a PostgreSQL lookup/update; compromised access tokens remain valid up to 15 minutes.

## Interview Defense
I chose short-lived 15-minute JWT access tokens paired with SHA-256 hashed, rotating refresh tokens in PostgreSQL so normal API calls stay stateless while still giving us real revocation and logout. Storing only the hash means a database dump cannot be used to mint sessions, and enforcing an explicit `type` claim prevents a refresh token from ever being used as an access token. If an already-rotated refresh token is replayed, we detect the reuse and immediately revoke all active refresh tokens for that user.
