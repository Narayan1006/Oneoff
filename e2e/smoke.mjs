import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const BASE_URL = process.env.E2E_BASE_URL || 'http://frontend:80';
const SCREENSHOT_DIR = '/work/docs/screenshots';

fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

async function checkSecurityHeaders(url) {
  const res = await fetch(url, { method: 'HEAD' });
  assert.equal(res.status, 200, `Expected 200 from ${url}, got ${res.status}`);
  const csp = res.headers.get('content-security-policy') || '';
  assert.ok(csp.includes("default-src 'self'"), `Missing default-src 'self' CSP on ${url}: ${csp}`);
  assert.ok(csp.includes("frame-ancestors 'none'"), `Missing frame-ancestors 'none' CSP on ${url}: ${csp}`);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(res.headers.get('referrer-policy'), `Missing Referrer-Policy on ${url}`);
}

async function runAxe(page, label) {
  const result = await new AxeBuilder({ page }).analyze();
  const serious = result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  assert.equal(serious.length, 0, `Serious/critical axe violations on ${label}: ${JSON.stringify(serious)}`);
  console.log(`Axe ${label}: total=${result.violations.length}, seriousOrCritical=0`);
}

const browser = await chromium.launch();
try {
  const contextA = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const pageA = await contextA.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  pageA.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  pageA.on('pageerror', (err) => pageErrors.push(String(err)));

  // 1. Check security headers on / and built JS asset
  await checkSecurityHeaders(`${BASE_URL}/`);
  const html = await (await fetch(`${BASE_URL}/`)).text();
  const assetMatch = html.match(/\/assets\/[^"]+\.js/);
  assert.ok(assetMatch, 'Expected built JS asset in index.html');
  await checkSecurityHeaders(`${BASE_URL}${assetMatch[0]}`);
  console.log(`Security headers verified on / and ${assetMatch[0]}`);

  // 2. Feed at 1280px + axe + screenshot
  await pageA.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
  await pageA.getByRole('heading', { name: /Today's drops/i }).waitFor();
  await pageA.screenshot({ path: path.join(SCREENSHOT_DIR, 'feed-1280.png'), fullPage: false });
  await runAxe(pageA, '/');

  // 3. Feed at 390px + mobile menu axe + screenshot
  await pageA.setViewportSize({ width: 390, height: 844 });
  await pageA.screenshot({ path: path.join(SCREENSHOT_DIR, 'feed-390.png'), fullPage: false });
  await pageA.getByRole('button', { name: 'Menu' }).click();
  await pageA.getByRole('dialog', { name: 'Mobile navigation' }).waitFor();
  await runAxe(pageA, '/ (mobile menu)');
  await pageA.keyboard.press('Escape');
  await pageA.setViewportSize({ width: 1280, height: 800 });

  // 4. Component detail page at 1280px and 390px + axe
  const firstCardLink = pageA.locator('article a').first();
  const compHref = await firstCardLink.getAttribute('href');
  assert.ok(compHref, 'Expected component card href');
  await firstCardLink.click();
  await pageA.waitForURL(/\/components\/.+/);
  await pageA.getByRole('button', { name: /Hold component/i }).waitFor();
  await pageA.screenshot({ path: path.join(SCREENSHOT_DIR, 'detail-1280.png'), fullPage: false });
  await runAxe(pageA, '/components/:id');

  await pageA.setViewportSize({ width: 390, height: 844 });
  await pageA.screenshot({ path: path.join(SCREENSHOT_DIR, 'detail-390.png'), fullPage: false });
  await pageA.setViewportSize({ width: 1280, height: 800 });

  // 5. Login & Register pages at 1280px and 390px + axe
  await pageA.getByRole('link', { name: 'Sign in' }).click();
  await pageA.waitForURL(`${BASE_URL}/login`);
  await pageA.screenshot({ path: path.join(SCREENSHOT_DIR, 'login-1280.png'), fullPage: false });
  await runAxe(pageA, '/login');
  await pageA.setViewportSize({ width: 390, height: 844 });
  await pageA.screenshot({ path: path.join(SCREENSHOT_DIR, 'login-390.png'), fullPage: false });
  await pageA.setViewportSize({ width: 1280, height: 800 });

  await pageA.getByRole('link', { name: 'Create an account' }).click();
  await pageA.waitForURL(`${BASE_URL}/register`);
  await pageA.screenshot({ path: path.join(SCREENSHOT_DIR, 'register-1280.png'), fullPage: false });
  await runAxe(pageA, '/register');
  await pageA.setViewportSize({ width: 390, height: 844 });
  await pageA.screenshot({ path: path.join(SCREENSHOT_DIR, 'register-390.png'), fullPage: false });
  await pageA.setViewportSize({ width: 1280, height: 800 });

  // 6. Register User A & User B via UI and open same AVAILABLE component (60s hold TTL in e2e profile)
  await pageA.getByLabel(/Email/i).fill(`alice_${Date.now()}@example.com`);
  await pageA.getByLabel(/Handle/i).fill(`alice_${String(Date.now()).slice(-6)}`);
  await pageA.getByLabel(/Password/i).fill('StrongPassword123!');
  await pageA.getByRole('button', { name: /Create account/i }).click();
  await pageA.waitForURL(`${BASE_URL}/`);
  await pageA.locator(`a[href="${compHref}"]`).first().click();
  await pageA.waitForURL(/\/components\/.+/);

  const contextB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const pageB = await contextB.newPage();
  await pageB.goto(`${BASE_URL}/register`);
  await pageB.getByLabel(/Email/i).fill(`bob_${Date.now()}@example.com`);
  await pageB.getByLabel(/Handle/i).fill(`bob_${String(Date.now()).slice(-6)}`);
  await pageB.getByLabel(/Password/i).fill('StrongPassword123!');
  await pageB.getByRole('button', { name: /Create account/i }).click();
  await pageB.waitForURL(`${BASE_URL}/`);
  await pageB.locator(`a[href="${compHref}"]`).first().click();
  await pageB.waitForURL(/\/components\/.+/);

  // 7. User A places hold -> ActiveHoldBanner appears -> run axe with banner visible
  await pageA.getByRole('button', { name: /Hold component/i }).click();
  await pageA.getByText(/Active hold/i).waitFor();
  await runAxe(pageA, '/components/:id (with ActiveHoldBanner)');

  // 8. User B tries to hold same component -> COMPONENT_UNAVAILABLE
  await pageB.getByRole('button', { name: /Hold component/i }).click();
  await pageB.getByText(/No longer available/i).waitFor();

  // 9. Authenticated /me/claims and /me/components + axe
  await pageA.getByRole('link', { name: 'My Claims' }).click();
  await pageA.waitForURL(`${BASE_URL}/me/claims`);
  await pageA.getByRole('heading', { name: 'My Claims' }).waitFor();
  await runAxe(pageA, '/me/claims');

  await pageA.getByRole('link', { name: 'My Components' }).click();
  await pageA.waitForURL(`${BASE_URL}/me/components`);
  await pageA.getByRole('heading', { name: 'My Components' }).waitFor();
  await runAxe(pageA, '/me/components');

  assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join('; ')}`);
  assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join('; ')}`);
  console.log('Playwright E2E + extended axe + CSP + screenshots PASSED');
} finally {
  await browser.close();
}
