# OneOff Frontend

React 19 + TypeScript + Vite + Tailwind CSS v4 (`@tailwindcss/vite`) client for OneOff.

## Running Locally via Docker (Windows-Safe)
Windows Smart App Control can block native Node binaries (such as Rollup) when `node_modules` is installed on the host. Use a named Docker volume (`oneoff_frontend_node_modules`) for `/app/node_modules` so `node_modules` never lands on the Windows host:

```powershell
docker run --rm -v "${PWD}\frontend:/app" -v oneoff_frontend_node_modules:/app/node_modules -w /app node:22-alpine sh -c "npm ci && npm run lint && npm run typecheck && npm test && npm run build"
```

## Running the Full Stack (`docker compose`)
Start PostgreSQL, the Spring Boot backend, and the Nginx-served frontend together on `http://localhost:5173`:

```powershell
$env:POSTGRES_PASSWORD="dev-db-password"
$env:JWT_SECRET="dev-jwt-secret-key-at-least-32-chars-long"
$env:ADMIN_PASSWORD="StrongLocalAdminPassword123!"
docker compose --profile web up --build -d
```

## Running Playwright E2E + Axe Accessibility Smoke Test (Docker)
With `docker compose --profile e2e` running (`SPRING_PROFILES_ACTIVE=e2e`, `E2E_ENABLED=true`, normal rate limits, 60s hold TTL, 12 seeded demo components):

```powershell
docker run --rm --network oneoff_default -v "${PWD}:/work" -v oneoff_e2e_node_modules:/work/e2e/node_modules -w /work/e2e mcr.microsoft.com/playwright:v1.51.1-noble sh -c "npm ci --no-audit --no-fund && node smoke.mjs"
```

## In-Memory Token Tradeoff & `HttpOnly` Cookie Upgrade Path
- **Current v1 behavior**: Access and refresh JWTs are kept **strictly in memory** (`createInMemoryTokenStore` in `src/api/client.ts`) and are **never** written to `localStorage` or `sessionStorage`. This prevents XSS scripts from reading persistent storage tokens, at the tradeoff that a full browser page refresh clears the in-memory session and requires signing in again.
- **What `HttpOnly` cookie refresh would require on the backend**:
  1. `POST /api/auth/login` and `POST /api/auth/refresh` set `Set-Cookie: refresh_token=<token>; HttpOnly; Secure; SameSite=Lax; Path=/api/auth` instead of returning the refresh token in JSON.
  2. `POST /api/auth/refresh` and `POST /api/auth/logout` read the cookie, and `SecurityConfig` sets `allowCredentials(true)` with explicit `ALLOWED_ORIGINS` (already supported) plus CSRF/Origin header verification on refresh/logout.

## CORS & `ALLOWED_ORIGINS`
- In local Vite dev (`npm run dev`), `vite.config.ts` proxies `/api` to `http://localhost:8080`.
- In `docker compose --profile web`, Nginx proxies `/api/` to `http://backend:8080/api/` on the same origin (`http://localhost:5173`), and `backend` configures `ALLOWED_ORIGINS=${ALLOWED_ORIGINS:-http://localhost:5173,http://127.0.0.1:5173}`. If you host the frontend on a different origin, set `ALLOWED_ORIGINS` to that exact origin (no wildcard `*` when credentials are enabled).

## Idempotency Attempt Rules (`src/api/idempotency.ts`)
- `IdempotencyAttemptManager` generates one UUID per logical confirm attempt (`confirm-<claimId>`).
- On a network error, timeout (`408`), `429`, or `503` (unknown outcome), the key is **retained** so clicking Retry sends the exact same `Idempotency-Key`.
- On any definitive `4xx` business error (e.g., `409 HOLD_EXPIRED`, `422 IDEMPOTENCY_KEY_REUSE`) or `2xx` completion, the attempt is cleared so the next click starts a **new attempt** with a **new UUID**.
- `Idempotent-Replay: true` responses refresh state cleanly without showing a duplicate success banner.

## Error-Code Mapping (`src/api/errors.ts`)
| Server Code / Status | User Message & Next Action |
| --- | --- |
| `COMPONENT_UNAVAILABLE` | *"This component was just claimed or acquired by another user."* -> refetches component + link to `/` |
| `ACTIVE_HOLD_EXISTS` | *"You already have an active hold. Confirm or cancel it first."* -> link to `/me/claims` |
| `QUOTA_EXCEEDED` | *"You have reached your 7-day claim limit. Next slot opens on \<local time\>."* -> link to `/me/claims` |
| `HOLD_EXPIRED` | *"Your 10-minute hold expired before confirmation."* -> refetches quota/component + link to `/` |
| `NOT_DROPPED_YET` | *"This component has not reached its scheduled drop time yet."* -> keeps Hold disabled |
| `429` / `503` | Shows `Retry in Ns` countdown and auto-re-enables the button when `Retry-After` elapses |
| `401` (refresh failed) | Clears in-memory tokens, logs out, and redirects to `/login` returning to original route after login |
| Fallback | Shows safe generic message + `requestId` reference if present; never raw stack traces |

## Download Approach (`src/pages/MyComponentsPage.tsx`)
- Uses `fetch` with `Authorization: Bearer ...` (triggering single-flight refresh + retry once on `401`), reads the response `Blob`, extracts the sanitized filename from `Content-Disposition` (with fallback `component-<id>.zip`), creates a temporary `URL.createObjectURL(blob)`, clicks a temporary `<a download>`, and immediately calls `URL.revokeObjectURL(url)` without retaining the blob in React state.
