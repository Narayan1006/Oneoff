# ADR-017: Server-Side Admin Seeding & Operator Role Management (No Email-Based Elevation)

## Status
Accepted

## Context
OneOff has no email verification flow in V1: `POST /api/auth/register` accepts an unverified email string, normalizes it (`trim().toLowerCase()`), and creates a `Role.MEMBER` account. Granting `ADMIN` privileges based on matching an email domain or `ADMIN_EMAIL` rule at registration time would be unsafe because an email string without verification is not proof of ownership.

## Decision
1. **Public registration never grants `ADMIN`**: `AuthService.register` unconditionally assigns `Role.MEMBER` and ignores any client-supplied role field. Registering with the configured `ADMIN_EMAIL` (including case or whitespace variants) fails with the same generic `409 Conflict` duplicate-email response, while plus-addressing variants create separate `MEMBER` accounts.
2. **Server-side bootstrap only**: `AdminSeedConfig` (`ApplicationRunner`) seeds the initial `ADMIN` account before the API accepts requests, only if `existsByEmailIgnoreCase(adminEmail)` is `false`. Changing `ADMIN_PASSWORD` or `ADMIN_EMAIL` later does not silently mutate or promote existing users.
3. **Explicit operator CLI**: Role promotion/demotion (`promote`, `demote`) and admin password rotation (`rotate-password`) are performed exclusively via `OperatorCommandRunner` / `OperatorService` on the host/container, which uses `Argon2PasswordEncoder(16, 32, 1, 19456, 2)`, revokes all active refresh tokens for the target user, and writes an `admin_audit_events` row (`PROMOTE_ADMIN`, `DEMOTE_ADMIN`, `ROTATE_ADMIN_PASSWORD`). Existing access tokens expire within their short TTL (`900s` default).

## V2 Roadmap Item: Email Verification (Not Implemented in V1)
Adding email verification in V2 is straightforward (signed single-use verification token with expiry stored hashed in Postgres), with the following tradeoffs:
- **Pros**: Proves mailbox ownership, enables self-service password reset, reduces throwaway/spam registrations.
- **Cons**: Requires an external transactional email provider (SMTP/API key), DNS configuration (`SPF`, `DKIM`, `DMARC`), delivery/bounce monitoring, rate-limited resend flows, and higher signup friction for a single-VM portfolio deployment.
