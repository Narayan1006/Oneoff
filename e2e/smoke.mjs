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

  // 1. Check security headers on / and on a built JS asset
  await checkSecurityHeaders(`${BASE_URL}/`);
  const html = await (await fetch(`${BASE_URL}/`)).text();
  const assetMatch = html.match(/\/assets\/[^"]+\.js/);
  assert.ok(assetMatch, 'Expected built JS asset in index.html');
  await checkSecurityHeaders(`${BASE_URL}${assetMatch[0]}`);
  console.log(`Security headers verified on / and ${assetMatch[0]}`);

  // 2. Open feed at 1280px, run axe, save screenshot
  await pageA.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
  await pageA.getByRole('heading', { name: 'Component Drops' }).waitFor();
  await pageA.screenshot({ path: path.join(SCREENSHOT_DIR, 'feed-1280.png'), fullPage: false });

  const axeFeed = await new AxeBuilder({ page: pageA }).analyze();
  const seriousFeed = axeFeed.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  assert.equal(seriousFeed.length, 0, `Serious/critical axe violations on /: ${JSON.stringify(seriousFeed)}`);
  console.log(`Axe / violations: total=${axeFeed.violations.length}, seriousOrCritical=0`);

  // 3. Open feed at 390px and save screenshot
  await pageA.setViewportSize({ width: 390, height: 844 });
  await pageA.screenshot({ path: path.join(SCREENSHOT_DIR, 'feed-390.png'), fullPage: false });
  await pageA.setViewportSize({ width: 1280, height: 800 });

  // 4. Navigate to first component page and run axe
  const firstCardLink = pageA.locator('article a').first();
  const compHref = await firstCardLink.getAttribute('href');
  assert.ok(compHref, 'Expected component card href');
  await firstCardLink.click();
  await pageA.waitForURL(/\/components\/.+/);
  await pageA.getByRole('button', { name: /Hold component/i }).waitFor();

  const axeDetail = await new AxeBuilder({ page: pageA }).analyze();
  const seriousDetail = axeDetail.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  assert.equal(seriousDetail.length, 0, `Serious/critical axe violations on detail: ${JSON.stringify(seriousDetail)}`);
  console.log(`Axe detail violations: total=${axeDetail.violations.length}, seriousOrCritical=0`);

  // 5. Register User A and User B via UI, both open the same component page while it is AVAILABLE
  await pageA.getByRole('link', { name: 'Register' }).click();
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

  // 6. User A places hold; User B immediately tries to hold the same component -> COMPONENT_UNAVAILABLE
  await pageA.getByRole('button', { name: /Hold component/i }).click();
  await pageA.getByText(/Active hold/i).waitFor();
  console.log('User A placed hold and sees Active hold banner');

  await pageB.getByRole('button', { name: /Hold component/i }).click();
  await pageB.getByText(/No longer available/i).waitFor();
  console.log('User B received COMPONENT_UNAVAILABLE ("No longer available") in UI');

  assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join('; ')}`);
  assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join('; ')}`);
  console.log('Playwright E2E + axe + CSP smoke test PASSED');
} finally {
  await browser.close();
}
