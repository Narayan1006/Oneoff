# ADR-004: Image Previews Instead of Live Code

## Context
Visitors need to see what a UI component looks like before claiming it, while source code must remain private until acquired.

## Decision
Serve **server-processed static images (PNG/JPG)** as public previews (GIF previews are out of scope for v1). Never render, execute, or bundle uploaded `.jsx` code on the server or in a public iframe.

## Alternatives
1. **Live Sandboxed `<iframe>` Preview** — requires bundling untrusted/AI-generated React code, exposes the app to XSS/data-exfiltration if sandbox misconfigured, and leaks the actual component DOM/CSS to visitors.
2. **Server-Side Headless Browser Screenshots (Playwright/Puppeteer)** — heavy memory/CPU footprint in Docker/CI and executes untrusted code on the server.

## Consequences
- **Positive**: Zero server-side code execution risk, zero DOM/CSS leakage to visitors, and fast CDN/API image caching.
- **Negative**: Previews are non-interactive; Admins must upload a static screenshot alongside the zip.

## Interview Defense
Rendering untrusted or AI-generated JSX in an iframe or headless browser introduces XSS, SSRF, and heavy container overhead, and it would leak the component's DOM/CSS before anyone claims it. By serving only server-processed static images, we eliminate code execution on the server and keep the source code completely private until claim. The tradeoff is non-interactive previews, which keeps v1 simple and memory-safe.
