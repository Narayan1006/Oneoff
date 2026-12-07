# ADR-014: Refresh Token Storage Strategy (Option b — HttpOnly Cookie)

## Context
Currently (M10 Steps 1–3), the frontend keeps both the access JWT and refresh JWT strictly in JavaScript memory (`createInMemoryTokenStore`). While this prevents XSS from reading persistent browser storage, any full browser page refresh clears the in-memory session and forces the user to sign in again.

## Options Compared

| Dimension | (a) In-Memory Only (Current) | (b) `HttpOnly; Secure; SameSite=Strict` Cookie (`/api/auth`) + In-Memory Access Token | (c) `localStorage` |
| --- | --- | --- | --- |
| **XSS Exposure** | Access & refresh tokens live in JS heap; XSS can exfiltrate while tab is open, but nothing persists across reloads. | Refresh token is **inaccessible to JS** (`HttpOnly`). XSS can only steal the short-lived (15m) access token or abuse the active tab. | **High risk**: any XSS payload can read both tokens persistently via `localStorage.getItem(...)`. |
| **CSRF Exposure** | Immune (uses `Authorization: Bearer` header, no cookies). | Refresh (`/api/auth/refresh`) and logout (`/api/auth/logout`) send the cookie automatically -> requires CSRF defense (see below). | Immune (uses `Authorization: Bearer` header). |
| **Page Refresh UX** | Logs user out on every F5 / reload. | Silent `POST /api/auth/refresh` on app boot restores the in-memory access token seamlessly. | Persists across reloads. |
| **Deployment Shape** | Works everywhere; same-origin Nginx `/api` proxy or CORS. | Best when frontend and `/api` share one origin (Nginx `/api` proxy in `docker-compose.yml`). Cross-origin requires `SameSite=None; Secure` (weaker CSRF) and `allowCredentials(true)`. | Works everywhere. |
| **CORS & Credentials** | `Authorization` header only; no cookies. | Requires `allowCredentials(true)` + exact `ALLOWED_ORIGINS` (already configured in `SecurityConfig.java`, never `*`). | No cookies needed. |
| **Logout** | Calls `/api/auth/logout` with refresh token body; clears memory. | Backend revokes token family in DB AND clears cookie via `Set-Cookie: oneoff_refresh=; Max-Age=0; Path=/api/auth; HttpOnly; Secure; SameSite=Strict`. | Deletes key from `localStorage`. |
| **Rotation & Reuse Detection (`ADR-011`)** | Unchanged; client sends `refreshToken` in JSON body. | Unchanged on DB layer; server reads cookie instead of JSON body, rotates token hash in `refresh_tokens`, revokes family on reuse, and issues new `Set-Cookie`. | Unchanged. |
| **Test Impact** | Zero cookie mocking needed. | Backend `AuthAndSecurityIT` must test cookie issuance/clearing, `Origin` check, and missing-cookie `401`. Frontend `ApiClient` tests remove `refreshToken` from JS state; Playwright E2E verifies F5 reload preserves session. | Minimal. |
| **Effort** | Already implemented. | Medium (~1 focused backend + frontend PR). | Low, but unacceptable security tradeoff. |

## CSRF Defenses Required for Option (b)
1. **`SameSite=Strict` + `Path=/api/auth`**: Browser withholds the cookie on cross-site navigations and on every non-`/api/auth` endpoint.
2. **`Origin` / `Referer` allowlist check**: On `POST /api/auth/refresh` and `POST /api/auth/logout`, reject requests whose `Origin` (or `Referer` origin) is present and not in `ALLOWED_ORIGINS`.
3. **Custom request header (`X-OneOff-Refresh: 1`)**: Require a non-simple header on `/api/auth/refresh` and `/api/auth/logout` so simple HTML `<form>` submissions cannot trigger them without a CORS preflight.

## Recommendation
Recommend **Option (b)** (`HttpOnly; Secure; SameSite=Strict` cookie scoped to `/api/auth` with in-memory access token and silent refresh on boot), because OneOff already deploys same-origin behind Nginx (`/api/` proxy in `frontend/nginx.conf`), keeps XSS blast radius minimal (refresh token never touches JS), preserves `ADR-011` rotation/reuse detection, and fixes the page-refresh UX gap.

> **Status**: **Accepted & Implemented** — `oneoff_refresh` is issued on `POST /api/auth/login` and `POST /api/auth/register` (`HttpOnly`, `SameSite=Strict`, `Path=/api/auth`, `Max-Age=<jwt-refresh-ttl-seconds>`, `Secure=true` by default and enforced in `prod`; `false` permitted only in `dev`, `web`, and `e2e` profiles), rotated via `POST /api/auth/refresh`, and cleared on `POST /api/auth/logout`. Both cookie endpoints enforce `X-OneOff-Refresh: 1` and `Origin`/`Referer` validation against `ALLOWED_ORIGINS` (`403 CSRF_FORBIDDEN`).
