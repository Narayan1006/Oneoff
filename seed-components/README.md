# OneOff Seed Components Tooling

Self-contained Dockerized pipeline for linting, rendering, accessibility/keyboard checking, screenshotting, zipping, testing, and uploading the 24 seed UI components.

Component sources (`seed-components/components/`) and generated artifacts (`seed-components/out/`, `*.zip`, `*.png`) are gitignored and never committed to the repository.

## Docker Commands (from repo root)

### 1. Install dependencies into named volume & run banned-pattern + JSX linter
```powershell
docker run --rm -v "${PWD}\seed-components:/work" -v oneoff_seed_node_modules:/work/tools/node_modules -w /work/tools mcr.microsoft.com/playwright:v1.51.1-noble sh -c "npm install && npm run lint"
```

### 2. Render previews (`1600x1200`), run axe + contrast + keyboard checks, and build `contact-sheet.png`
```powershell
docker run --rm -v "${PWD}\seed-components:/work" -v oneoff_seed_node_modules:/work/tools/node_modules -w /work/tools mcr.microsoft.com/playwright:v1.51.1-noble sh -c "npx vite --host 127.0.0.1 --port 4173 & sleep 3 && node render-and-check.mjs"
```

### 3. Build zips (`Component.jsx` + `README.md` only) & run the test suite
```powershell
docker run --rm -v "${PWD}\seed-components:/work" -v oneoff_seed_node_modules:/work/tools/node_modules -w /work/tools mcr.microsoft.com/playwright:v1.51.1-noble sh -c "npm run zips && npm test"
```

### 4. Bulk upload to a running OneOff stack
Set `API_BASE_URL` (on Windows Docker Desktop use `http://host.docker.internal:<port>` without `--network host`), `ADMIN_EMAIL`, and `ADMIN_PASSWORD` in your shell environment first (never commit or pass credentials on the command line).

By default, `upload.mjs` checks existing titles on the server and **skips** any component whose `title` already exists (`SKIP`). Pass `--allow-duplicate-titles` only if you explicitly want to upload a second copy alongside an existing title.

```powershell
# Dry run
docker run --rm -e API_BASE_URL -e ADMIN_EMAIL -e ADMIN_PASSWORD -v "${PWD}\seed-components:/work" -w /work/tools node:22.14.0-alpine node upload.mjs --dry-run

# Safe idempotent upload & schedule (skips existing titles; first 6 at +2m, rest 2/day at 20:00 IST)
docker run --rm -e API_BASE_URL -e ADMIN_EMAIL -e ADMIN_PASSWORD -v "${PWD}\seed-components:/work" -w /work/tools node:22.14.0-alpine node upload.mjs --schedule
```

### 5. Browse all 24 components locally in your browser
```powershell
docker run --rm -p 4173:4173 -v "${PWD}\seed-components:/work" -v oneoff_seed_node_modules:/work/tools/node_modules -w /work/tools mcr.microsoft.com/playwright:v1.51.1-noble npx vite --host 0.0.0.0 --port 4173
```
Then open `http://127.0.0.1:4173/` for the index page listing all 24 components.
