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

## In-Memory Token Tradeoff & `HttpOnly` Cookie Upgrade Path
- **Current v1 behavior**: Access and refresh JWTs are kept **strictly in memory** (`inMemoryTokenStore` in `src/api/client.ts`) and are **never** written to `localStorage` or `sessionStorage`. This prevents XSS scripts from reading persistent storage tokens, at the tradeoff that a full browser page refresh clears the in-memory session and requires signing in again.
- **What `HttpOnly` cookie refresh would require on the backend**:
  1. `POST /api/auth/login` and `POST /api/auth/refresh` set `Set-Cookie: refresh_token=<token>; HttpOnly; Secure; SameSite=Lax; Path=/api/auth` instead of returning the refresh token in JSON.
  2. `POST /api/auth/refresh` and `POST /api/auth/logout` read the cookie, and `SecurityConfig` sets `allowCredentials(true)` with explicit `ALLOWED_ORIGINS` (already supported) plus CSRF/Origin header verification on refresh/logout.

## CORS & `ALLOWED_ORIGINS`
- In local Vite dev (`npm run dev`), `vite.config.ts` proxies `/api` to `http://localhost:8080`.
- In `docker compose --profile web`, Nginx proxies `/api/` to `http://backend:8080/api/` on the same origin (`http://localhost:5173`), and `backend` configures `ALLOWED_ORIGINS=${ALLOWED_ORIGINS:-http://localhost:5173}`. If you host the frontend on a different origin, set `ALLOWED_ORIGINS` to that exact origin (no wildcard `*` when credentials are enabled).
