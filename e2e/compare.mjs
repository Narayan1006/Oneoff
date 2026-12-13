import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const APP_URL = process.env.E2E_BASE_URL || 'http://frontend:80';
const FIGMA_URL = process.env.FIGMA_REF_URL || 'http://oneoff-figma-ref:4174';
const COMPARE_DIR = '/work/docs/screenshots/compare';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@oneoff.local';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'e2e-ci-admin-password-123';

fs.mkdirSync(COMPARE_DIR, { recursive: true });

async function spaNavigate(page, targetPath) {
  await page.evaluate((p) => {
    window.history.pushState({}, '', p);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, targetPath);
  await page.waitForTimeout(250);
}

async function stitchSideBySide(stitchPage, leftBuf, rightBuf, leftLabel, rightLabel, outPath) {
  const b64Left = leftBuf.toString('base64');
  const b64Right = rightBuf.toString('base64');
  const dataUrl = await stitchPage.evaluate(
    async ({ l, r, ll, rl }) => {
      const loadImg = (src) =>
        new Promise((res, rej) => {
          const img = new Image();
          img.onload = () => res(img);
          img.onerror = rej;
          img.src = src;
        });
      const [imgL, imgR] = await Promise.all([
        loadImg(`data:image/png;base64,${l}`),
        loadImg(`data:image/png;base64,${r}`),
      ]);
      const gap = 24;
      const headerH = 36;
      const w = imgL.width + gap + imgR.width;
      const h = headerH + Math.max(imgL.height, imgR.height);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#E6E0D6';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#201A18';
      ctx.font = '600 14px sans-serif';
      ctx.fillText(ll, 12, 23);
      ctx.fillText(rl, imgL.width + gap + 12, 23);
      ctx.drawImage(imgL, 0, headerH);
      ctx.drawImage(imgR, imgL.width + gap, headerH);
      return canvas.toDataURL('image/png');
    },
    { l: b64Left, r: b64Right, ll: leftLabel, rl: rightLabel },
  );
  const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
  fs.writeFileSync(outPath, Buffer.from(base64, 'base64'));
  console.log(`Saved ${path.basename(outPath)}`);
}

async function waitForReady(url, label, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        console.log(`${label} ready at ${url}`);
        return;
      }
    } catch {
      // retry until deadline
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Timed out waiting for ${label} at ${url}`);
}

await waitForReady(`${APP_URL}/`, 'OneOff App');
await waitForReady(`${FIGMA_URL}/`, 'Figma Reference');

const browser = await chromium.launch();
try {
  // Fetch real previews from e2e backend to substitute Unsplash URLs in Figma reference
  const compsRes = await fetch(`${APP_URL}/api/components?page=0&size=24`);
  const compsJson = await compsRes.json();
  const previewBuffers = [];
  for (const item of (compsJson.content || []).slice(0, 8)) {
    const r = await fetch(`${APP_URL}${item.previewUrl}`);
    if (r.ok) previewBuffers.push(Buffer.from(await r.arrayBuffer()));
  }
  let previewIdx = 0;

  const stitchCtx = await browser.newContext();
  const stitchPage = await stitchCtx.newPage();

  const figmaCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await figmaCtx.route('https://images.unsplash.com/**', async (route) => {
    const buf = previewBuffers[previewIdx % Math.max(1, previewBuffers.length)];
    previewIdx += 1;
    await route.fulfill({ status: 200, contentType: 'image/png', body: buf });
  });
  // Block external Google Fonts in figma reference so it renders reliably offline in Docker
  await figmaCtx.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await figmaCtx.route('https://fonts.gstatic.com/**', (route) => route.abort());
  const figmaPage = await figmaCtx.newPage();
  await figmaPage.goto(FIGMA_URL, { waitUntil: 'load' });
  await figmaPage.waitForTimeout(500);
  const figmaFonts = await figmaPage.evaluate(async () => {
    await document.fonts.ready;
    return Array.from(new Set([...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family)));
  });
  console.log('Loaded fonts (Figma Reference):', figmaFonts.join(', '));

  const appCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const appPage = await appCtx.newPage();
  await appPage.goto(`${APP_URL}/`, { waitUntil: 'load' });
  await appPage.getByRole('heading', { name: /One thing\./i }).waitFor();
  await appPage.waitForTimeout(400);
  const appFonts = await appPage.evaluate(async () => {
    await document.fonts.ready;
    return Array.from(new Set([...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family)));
  });
  console.log('Loaded fonts (OneOff App):', appFonts.join(', '));

  // 1. Feed 1280 & 390
  await figmaPage.getByRole('button', { name: 'Feed' }).click();
  await figmaPage.waitForTimeout(300);
  const fFeed1280 = await figmaPage.screenshot({ fullPage: true });
  const aFeed1280 = await appPage.screenshot({ fullPage: true });
  await stitchSideBySide(stitchPage, fFeed1280, aFeed1280, 'Figma Reference (1280)', 'OneOff App (1280)', path.join(COMPARE_DIR, 'feed-1280.png'));

  await figmaPage.setViewportSize({ width: 390, height: 844 });
  await appPage.setViewportSize({ width: 390, height: 844 });
  await figmaPage.waitForTimeout(200);
  await appPage.waitForTimeout(200);
  const fFeed390 = await figmaPage.screenshot({ fullPage: true });
  const aFeed390 = await appPage.screenshot({ fullPage: true });
  await stitchSideBySide(stitchPage, fFeed390, aFeed390, 'Figma Reference (390)', 'OneOff App (390)', path.join(COMPARE_DIR, 'feed-390.png'));

  // 2. Real-viewport (fullPage: false) checks at 390, 768, 1280, 1600 for 02 Dropping soon band
  for (const [w, h] of [
    [390, 844],
    [768, 1024],
    [1280, 800],
    [1600, 900],
  ]) {
    await figmaPage.setViewportSize({ width: w, height: h });
    await appPage.setViewportSize({ width: w, height: h });
    await figmaPage.getByText('Dropping soon').first().scrollIntoViewIfNeeded();
    await appPage.getByText('Dropping soon').first().scrollIntoViewIfNeeded();
    await figmaPage.waitForTimeout(150);
    await appPage.waitForTimeout(150);
    const fb = await figmaPage.screenshot({ fullPage: false });
    const ab = await appPage.screenshot({ fullPage: false });
    await stitchSideBySide(stitchPage, fb, ab, `Figma Band (${w}x${h})`, `OneOff Band (${w}x${h})`, path.join(COMPARE_DIR, `viewport-band-${w}.png`));
  }

  // 3. Mobile menu at 390
  await figmaPage.setViewportSize({ width: 390, height: 844 });
  await appPage.setViewportSize({ width: 390, height: 844 });
  await figmaPage.evaluate(() => window.scrollTo(0, 0));
  await appPage.evaluate(() => window.scrollTo(0, 0));
  await figmaPage.getByRole('button', { name: 'Menu' }).click();
  await appPage.getByRole('button', { name: 'Menu' }).click();
  await figmaPage.waitForTimeout(200);
  await appPage.waitForTimeout(200);
  const fMenu = await figmaPage.screenshot({ fullPage: false });
  const aMenu = await appPage.screenshot({ fullPage: false });
  await stitchSideBySide(stitchPage, fMenu, aMenu, 'Figma Mobile Menu (390)', 'OneOff Mobile Menu (390)', path.join(COMPARE_DIR, 'mobile-menu-390.png'));
  await figmaPage.getByRole('button', { name: 'Close' }).click();
  await appPage.getByRole('button', { name: 'Close' }).click();

  // 4. Auth (Login) at 1280 & 390
  await figmaPage.setViewportSize({ width: 1280, height: 800 });
  await appPage.setViewportSize({ width: 1280, height: 800 });
  await figmaPage.getByRole('button', { name: 'Auth' }).click();
  await spaNavigate(appPage, '/login');
  const fLogin1280 = await figmaPage.screenshot({ fullPage: true });
  const aLogin1280 = await appPage.screenshot({ fullPage: true });
  await stitchSideBySide(stitchPage, fLogin1280, aLogin1280, 'Figma Auth (1280)', 'OneOff Login (1280)', path.join(COMPARE_DIR, 'login-1280.png'));

  // Register and hold a live component in our app to compare detail-live, detail-held, holdbar viewports, my-claims, my-components
  await spaNavigate(appPage, '/register');
  await appPage.getByLabel(/Email/i).fill(`cmp_${Date.now()}@example.com`);
  await appPage.getByLabel(/Handle/i).fill(`cmp_${String(Date.now()).slice(-5)}`);
  await appPage.getByLabel(/Password/i).fill('StrongPassword123!');
  await appPage.getByRole('button', { name: /Create account/i }).click();
  await appPage.waitForURL(`${APP_URL}/`);

  const liveHref = await appPage.locator('section[aria-labelledby="section-live"] article a').first().getAttribute('href');
  await spaNavigate(appPage, liveHref);
  await figmaPage.getByRole('button', { name: 'Component', exact: true }).click();
  await figmaPage.waitForTimeout(250);
  const fComp1280 = await figmaPage.screenshot({ fullPage: true });
  const aComp1280 = await appPage.screenshot({ fullPage: true });
  await stitchSideBySide(stitchPage, fComp1280, aComp1280, 'Figma Component (1280)', 'OneOff Component Live (1280)', path.join(COMPARE_DIR, 'detail-live-1280.png'));

  // Hold component -> compare Held-by-you detail & Hold Bar at 390, 768, 1280, 1600 real viewports!
  await appPage.getByRole('button', { name: /Hold component/i }).click();
  await appPage.getByLabel('Active hold banner').waitFor();
  await figmaPage.getByRole('button', { name: 'Hold flow', exact: true }).click();
  await figmaPage.waitForTimeout(250);
  const fHeld1280 = await figmaPage.screenshot({ fullPage: true });
  const aHeld1280 = await appPage.screenshot({ fullPage: true });
  await stitchSideBySide(stitchPage, fHeld1280, aHeld1280, 'Figma Held (1280)', 'OneOff Held by You (1280)', path.join(COMPARE_DIR, 'detail-held-1280.png'));
  for (const [w, h] of [
    [390, 844],
    [768, 1024],
    [1280, 800],
    [1600, 900],
  ]) {
    await figmaPage.setViewportSize({ width: w, height: h });
    await appPage.setViewportSize({ width: w, height: h });
    await figmaPage.waitForTimeout(150);
    await appPage.waitForTimeout(150);
    const fh = await figmaPage.screenshot({ fullPage: false });
    const ah = await appPage.screenshot({ fullPage: false });
    await stitchSideBySide(stitchPage, fh, ah, `Figma Hold Bar (${w}x${h})`, `OneOff Hold Bar (${w}x${h})`, path.join(COMPARE_DIR, `viewport-holdbar-${w}.png`));
  }

  // My Claims & My Components
  await figmaPage.setViewportSize({ width: 1280, height: 800 });
  await appPage.setViewportSize({ width: 1280, height: 800 });
  await figmaPage.getByRole('button', { name: 'Library', exact: true }).click();
  await spaNavigate(appPage, '/me/claims');
  const fClaims = await figmaPage.screenshot({ fullPage: true });
  const aClaims = await appPage.screenshot({ fullPage: true });
  await stitchSideBySide(stitchPage, fClaims, aClaims, 'Figma Library/Claims (1280)', 'OneOff My Claims (1280)', path.join(COMPARE_DIR, 'my-claims-1280.png'));

  // Confirm -> My Components
  await appPage.getByRole('button', { name: 'Confirm' }).first().click();
  await appPage.waitForTimeout(600);
  await spaNavigate(appPage, '/me/components');
  const aMyComp = await appPage.screenshot({ fullPage: true });
  await stitchSideBySide(stitchPage, fClaims, aMyComp, 'Figma Library (1280)', 'OneOff My Components (1280)', path.join(COMPARE_DIR, 'my-components-1280.png'));

  // Utility 404
  await figmaPage.getByRole('button', { name: 'Utility', exact: true }).click();
  await spaNavigate(appPage, '/does-not-exist-404');
  const fUtil = await figmaPage.screenshot({ fullPage: true });
  const a404 = await appPage.screenshot({ fullPage: true });
  await stitchSideBySide(stitchPage, fUtil, a404, 'Figma Utility (1280)', 'OneOff 404 Page (1280)', path.join(COMPARE_DIR, 'utility-404-1280.png'));

  // Admin Upload
  const adminCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const adminPage = await adminCtx.newPage();
  await adminPage.goto(`${APP_URL}/login`, { waitUntil: 'load' });
  await adminPage.getByLabel(/Email/i).fill(ADMIN_EMAIL);
  await adminPage.getByLabel(/Password/i).fill(ADMIN_PASSWORD);
  await adminPage.getByRole('button', { name: 'Sign in' }).click();
  await adminPage.waitForURL(`${APP_URL}/admin`);
  await spaNavigate(adminPage, '/admin/upload');
  await figmaPage.getByRole('button', { name: 'Admin', exact: true }).click();
  await figmaPage.waitForTimeout(250);
  const fAdmin = await figmaPage.screenshot({ fullPage: true });
  const aAdmin = await adminPage.screenshot({ fullPage: true });
  await stitchSideBySide(stitchPage, fAdmin, aAdmin, 'Figma Admin (1280)', 'OneOff Admin Upload (1280)', path.join(COMPARE_DIR, 'admin-upload-1280.png'));

  await spaNavigate(adminPage, '/admin');
  await adminPage.waitForTimeout(250);
  const aAdminGallery = await adminPage.screenshot({ fullPage: true });
  await stitchSideBySide(stitchPage, fAdmin, aAdminGallery, 'Figma Admin (1280)', 'OneOff Admin Gallery (1280)', path.join(COMPARE_DIR, 'admin-gallery-1280.png'));

  await spaNavigate(adminPage, '/admin/schedule');
  await adminPage.waitForTimeout(250);
  const aAdminSchedule = await adminPage.screenshot({ fullPage: true });
  await stitchSideBySide(stitchPage, fAdmin, aAdminSchedule, 'Figma Admin (1280)', 'OneOff Admin Schedule (1280)', path.join(COMPARE_DIR, 'admin-schedule-1280.png'));

  console.log('Comparison sheets and real-viewport checks COMPLETE.');
} finally {
  await browser.close();
}
