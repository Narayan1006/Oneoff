import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const BASE_URL = process.env.E2E_BASE_URL || 'http://frontend:80';
const ALLOWED_ORIGIN = new URL(BASE_URL).origin;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@oneoff.local';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'e2e-ci-admin-password-123';
const SCREENSHOT_DIR = '/work/docs/screenshots';

fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

// Minimal valid 1x1 PNG (RGBA)
function createMinimalPng() {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  function crc32(buf) {
    let crc = 0xffffffff;
    for (const b of buf) {
      crc ^= b;
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }
  function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, 'ascii');
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, c]);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(16, 0);
  ihdr.writeUInt32BE(12, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const rawRow = Buffer.alloc(1 + 16 * 3, 240);
  rawRow[0] = 0;
  const rows = Buffer.concat(Array.from({ length: 12 }, () => rawRow));
  const idat = zlib.deflateSync(rows);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// Minimal valid stored ZIP with Component.jsx and README.md
function createMinimalZip() {
  const files = [
    { name: 'Component.jsx', content: Buffer.from('export default function Component() { return <div>OneOff</div>; }\n') },
    { name: 'README.md', content: Buffer.from('# Sample Component\n\nSingle-owner React + Tailwind component.\n') },
  ];
  function crc32(buf) {
    let crc = 0xffffffff;
    for (const b of buf) {
      crc ^= b;
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const f of files) {
    const nameBuf = Buffer.from(f.name, 'utf8');
    const crc = crc32(f.content);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 8); // store
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(f.content.length, 18);
    local.writeUInt32LE(f.content.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, f.content);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(f.content.length, 20);
    central.writeUInt32LE(f.content.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + f.content.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, eocd]);
}

async function runAxe(page, label) {
  const result = await new AxeBuilder({ page }).analyze();
  const serious = result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  assert.equal(serious.length, 0, `Serious/critical axe violations on ${label}: ${JSON.stringify(serious)}`);
  console.log(`Axe ${label}: total=${result.violations.length}, seriousOrCritical=0`);
}

async function checkTinyTextAndOverflow(page, label) {
  const stats = await page.evaluate(() => {
    const overflow = document.documentElement.scrollWidth > window.innerWidth;
    const tiny = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (!node.textContent || !node.textContent.trim()) continue;
      const el = node.parentElement;
      if (!el) continue;
      const cs = window.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (el.closest('.sr-only')) continue;
      const fsPx = parseFloat(cs.fontSize);
      if (fsPx < 12) {
        tiny.push({ tag: el.tagName, fsPx, text: node.textContent.trim().slice(0, 30) });
      }
    }
    return { overflow, scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, tiny };
  });
  assert.equal(stats.tiny.length, 0, `Sub-12px text found on ${label}: ${JSON.stringify(stats.tiny)}`);
  assert.equal(stats.overflow, false, `Horizontal overflow on ${label}: ${stats.scrollWidth} > ${stats.innerWidth}`);
}

async function spaNavigate(page, targetPath) {
  await page.evaluate((p) => {
    window.history.pushState({}, '', p);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, targetPath);
}

async function captureBothViewports(page, name) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${name}-1280.png`), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  await checkTinyTextAndOverflow(page, `${name}@390`);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${name}-390.png`), fullPage: true });

  await page.setViewportSize({ width: 1280, height: 800 });
}

const externalRequests = [];
function attachNetworkAudit(page) {
  page.on('request', (req) => {
    const url = req.url();
    if (!url.startsWith(ALLOWED_ORIGIN) && !url.startsWith('data:') && !url.startsWith('blob:')) {
      externalRequests.push(url);
    }
  });
}

const browser = await chromium.launch();
try {
  const ctxAdmin = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const pageAdmin = await ctxAdmin.newPage();
  attachNetworkAudit(pageAdmin);

  // 1. Login as Admin, upload 2 components (1 live now via schedule or immediate, 1 upcoming), verify gallery & schedule
  await pageAdmin.goto(`${BASE_URL}/login`, { waitUntil: 'load' });
  await captureBothViewports(pageAdmin, 'login');
  await runAxe(pageAdmin, '/login');

  await pageAdmin.getByLabel(/Email/i).fill(ADMIN_EMAIL);
  await pageAdmin.getByLabel(/Password/i).fill(ADMIN_PASSWORD);
  await pageAdmin.getByRole('button', { name: 'Sign in' }).click();
  await pageAdmin.waitForURL(`${BASE_URL}/admin`);

  // Verify Admin link is visible in header for admin
  await pageAdmin.getByRole('link', { name: 'Admin' }).waitFor();
  await captureBothViewports(pageAdmin, 'admin-gallery');
  await runAxe(pageAdmin, '/admin');

  // Upload a valid zip + png
  const tmpDir = '/tmp/oneoff-audit-upload';
  fs.mkdirSync(tmpDir, { recursive: true });
  const zipPath = path.join(tmpDir, 'audit-component.zip');
  const pngPath = path.join(tmpDir, 'audit-preview.png');
  fs.writeFileSync(zipPath, createMinimalZip());
  fs.writeFileSync(pngPath, createMinimalPng());

  // Invalid zip & oversized image inline validation checks
  const badZipPath = path.join(tmpDir, 'bad-file.txt');
  fs.writeFileSync(badZipPath, 'not a zip archive');
  const hugeImgPath = path.join(tmpDir, 'huge-preview.png');
  fs.writeFileSync(hugeImgPath, Buffer.alloc(5 * 1024 * 1024 + 1024, 0));

  await pageAdmin.getByRole('link', { name: 'Upload component' }).click();
  await pageAdmin.waitForURL(`${BASE_URL}/admin/upload`);
  await captureBothViewports(pageAdmin, 'admin-upload');
  await runAxe(pageAdmin, '/admin/upload');

  // Verify word-spacing gap on headings across 390, 768, 1280, 1600 viewports using Range.getClientRects()
  for (const [w, h] of [
    [390, 844],
    [768, 1024],
    [1280, 800],
    [1600, 900],
  ]) {
    await pageAdmin.setViewportSize({ width: w, height: h });
    const gaps = await pageAdmin.evaluate(() => {
      const results = [];
      for (const heading of document.querySelectorAll('h1, h2')) {
        const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          const text = node.textContent || '';
          const regex = /(\S+)\s+(\S+)/g;
          let match;
          while ((match = regex.exec(text)) !== null) {
            const r1 = document.createRange();
            r1.setStart(node, match.index);
            r1.setEnd(node, match.index + match[1].length);
            const r2 = document.createRange();
            const secondStart = match.index + match[0].length - match[2].length;
            r2.setStart(node, secondStart);
            r2.setEnd(node, secondStart + match[2].length);
            const rects1 = r1.getClientRects();
            const rects2 = r2.getClientRects();
            if (rects1.length && rects2.length) {
              const last1 = rects1[rects1.length - 1];
              const first2 = rects2[0];
              if (Math.abs(last1.top - first2.top) < last1.height * 0.6) {
                results.push({
                  pair: `${match[1]} ${match[2]}`,
                  gap: Number((first2.left - last1.right).toFixed(2)),
                });
              }
            }
            regex.lastIndex = secondStart;
          }
        }
      }
      return results;
    });
    for (const g of gaps) {
      assert.ok(g.gap >= 1.5, `Word spacing too narrow (${g.gap}px) at ${w}px for "${g.pair}"`);
    }
  }
  await pageAdmin.setViewportSize({ width: 1280, height: 800 });

  const uniqueTitle = `Audit Pill Nav ${Date.now().toString().slice(-4)}`;
  await pageAdmin.getByLabel(/Title/i).fill(uniqueTitle);
  await pageAdmin.getByLabel(/Description/i).fill('Single-owner editorial navigation bar for the UI audit.');
  await pageAdmin.locator('#up-zip').setInputFiles(badZipPath);
  await pageAdmin.locator('#up-image').setInputFiles(pngPath);
  await pageAdmin.getByRole('button', { name: /Upload as draft/i }).click();
  await pageAdmin.getByRole('alert').filter({ hasText: /zip/i }).waitFor();

  await pageAdmin.locator('#up-zip').setInputFiles(zipPath);
  await pageAdmin.locator('#up-image').setInputFiles(hugeImgPath);
  await pageAdmin.getByRole('button', { name: /Upload as draft/i }).click();
  await pageAdmin.getByRole('alert').filter({ hasText: /5 MB|image/i }).waitFor();

  await pageAdmin.locator('#up-image').setInputFiles(pngPath);
  await pageAdmin.getByRole('button', { name: /Upload as draft/i }).click();
  await pageAdmin.getByText(/Component uploaded/i).waitFor();
  await pageAdmin.getByRole('link', { name: /Admin console/i }).click();
  await pageAdmin.waitForURL(`${BASE_URL}/admin`);
  await pageAdmin.getByText(uniqueTitle).waitFor();
  // Admin gallery must render the UPCOMING component preview via authorized object URL
  await pageAdmin.locator(`img[alt="${uniqueTitle} admin preview"]`).waitFor();
  console.log(`Admin upload verified in gallery: ${uniqueTitle}`);

  // Fix a typo via Edit
  const rowCard = pageAdmin.locator('article').filter({ hasText: uniqueTitle });
  await rowCard.getByRole('button', { name: 'Edit' }).click();
  const fixedTitle = `${uniqueTitle} Fixed`;
  await rowCard.getByLabel('Title').fill(fixedTitle);
  await rowCard.getByRole('button', { name: 'Save changes' }).click();
  await pageAdmin.getByText(fixedTitle).waitFor();
  console.log(`Admin edit verified: ${fixedTitle}`);

  // Replace preview image
  const fixedCard = pageAdmin.locator('article').filter({ hasText: fixedTitle });
  await fixedCard.getByRole('button', { name: 'Replace files' }).click();
  await fixedCard.getByLabel(/Replacement Screenshot/i).setInputFiles(pngPath);
  await fixedCard.locator('form button[type="submit"]').click();
  await pageAdmin.getByText(/Replaced component files/i).waitFor();
  console.log('Admin replace files verified');

  // Schedule page + 14-day calendar
  await pageAdmin.getByRole('link', { name: 'Drop schedule' }).click();
  await pageAdmin.waitForURL(`${BASE_URL}/admin/schedule`);
  await pageAdmin.getByRole('region', { name: /Next 14 days drop calendar/i }).waitFor();
  await captureBothViewports(pageAdmin, 'admin-schedule');
  await runAxe(pageAdmin, '/admin/schedule');
  await pageAdmin.getByRole('button', { name: /Auto-assign unscheduled/i }).click();
  await pageAdmin.getByRole('button', { name: /Confirm auto-assign/i }).click();
  await pageAdmin.getByText(/Auto-assigned/i).waitFor();
  console.log('Admin schedule auto-assign verified');

  // Return to gallery and delete the test component
  await pageAdmin.getByRole('link', { name: /Admin console/i }).click();
  await pageAdmin.waitForURL(`${BASE_URL}/admin`);
  const delCard = pageAdmin.locator('article').filter({ hasText: fixedTitle });
  await delCard.getByRole('button', { name: 'Delete' }).click();
  await delCard.getByRole('button', { name: 'Confirm delete' }).click();
  await pageAdmin.getByText(fixedTitle).waitFor({ state: 'detached' });
  console.log('Admin delete verified');
  console.log('Admin schedule auto-assign verified');

  // Capture signed-out Feed & Upcoming/Live component detail states
  const ctxAnon = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const pageAnon = await ctxAnon.newPage();
  attachNetworkAudit(pageAnon);

  await pageAnon.goto(`${BASE_URL}/register`, { waitUntil: 'load' });
  await captureBothViewports(pageAnon, 'register');
  await runAxe(pageAnon, '/register');

  await pageAnon.goto(`${BASE_URL}/`, { waitUntil: 'load' });
  await pageAnon.getByRole('heading', { name: /One thing\./i }).waitFor();
  await captureBothViewports(pageAnon, 'feed');
  await runAxe(pageAnon, '/');

  // Signed-out detail (live if available, else first card)
  const cards = pageAnon.locator('article a');
  const firstHref = await cards.first().getAttribute('href');
  if (firstHref) {
    await pageAnon.goto(`${BASE_URL}${firstHref}`, { waitUntil: 'load' });
    await captureBothViewports(pageAnon, 'detail-signedout');
    await runAxe(pageAnon, '/components/:id (signed-out)');
  }

  // Upcoming detail if present: verify anonymous preview request is 404 and no <img> renders
  const upcomingHref = await pageAnon.locator('section[aria-labelledby="section-upcoming"] article a').first().getAttribute('href').catch(() => null);
  if (upcomingHref) {
    const upcomingId = upcomingHref.split('/').pop();
    const anonPreviewRes = await pageAnon.request.get(`${BASE_URL}/api/components/${upcomingId}/preview`);
    assert.equal(anonPreviewRes.status(), 404, `Expected 404 for anonymous UPCOMING preview, got ${anonPreviewRes.status()}`);
    await pageAnon.goto(`${BASE_URL}${upcomingHref}`, { waitUntil: 'load' });
    await pageAnon.getByText(/The preview appears when the drop goes live\./i).first().waitFor();
    assert.equal(await pageAnon.locator('img').count(), 0, 'UPCOMING detail page must not render any <img>');
    await captureBothViewports(pageAnon, 'detail-soon');
  }

  // Register Member A, verify Admin link is NOT visible, verify /admin shows Not allowed
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const pageA = await ctxA.newPage();
  attachNetworkAudit(pageA);

  const memberEmail = `audit_a_${Date.now()}@example.com`;
  await pageA.goto(`${BASE_URL}/register`, { waitUntil: 'load' });
  await pageA.getByLabel(/Email/i).fill(memberEmail);
  await pageA.getByLabel(/Handle/i).fill(`audita_${String(Date.now()).slice(-5)}`);
  await pageA.getByLabel(/Password/i).fill('StrongPassword123!');
  await pageA.getByRole('button', { name: /Create account/i }).click();
  await pageA.waitForURL(`${BASE_URL}/`);

  // Sign out and sign back in via /login with no redirect -> MEMBER must land on feed (/)
  await pageA.getByRole('button', { name: /Sign out/i }).click();
  await pageA.goto(`${BASE_URL}/login`, { waitUntil: 'load' });
  await pageA.getByLabel(/Email/i).fill(memberEmail);
  await pageA.getByLabel(/Password/i).fill('StrongPassword123!');
  await pageA.getByRole('button', { name: 'Sign in' }).click();
  await pageA.waitForURL(`${BASE_URL}/`);

  const adminLinksCount = await pageA.getByRole('link', { name: 'Admin' }).count();
  assert.equal(adminLinksCount, 0, 'Member must not see Admin link in header');

  await spaNavigate(pageA, '/admin');
  await pageA.getByRole('heading', { name: /Not allowed/i }).waitFor();
  await captureBothViewports(pageA, 'admin-not-allowed');
  await runAxe(pageA, '/admin (not allowed)');

  // Check if there is an AVAILABLE component on feed
  await spaNavigate(pageA, '/');
  const liveHref = await pageA.locator('section[aria-labelledby="section-live"] article a').first().getAttribute('href').catch(() => null);
  if (liveHref) {
    await spaNavigate(pageA, liveHref);
    await captureBothViewports(pageA, 'detail-live');
    await runAxe(pageA, '/components/:id (live signed-in)');

    // Hold it
    await pageA.getByRole('button', { name: /Hold component/i }).click();
    await pageA.getByLabel('Active hold banner').waitFor();
    await captureBothViewports(pageA, 'detail-held-by-me');
    await runAxe(pageA, '/components/:id (held by me)');

    // Member B sees other-hold
    const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pageB = await ctxB.newPage();
    attachNetworkAudit(pageB);
    await pageB.goto(`${BASE_URL}/register`, { waitUntil: 'load' });
    await pageB.getByLabel(/Email/i).fill(`audit_b_${Date.now()}@example.com`);
    await pageB.getByLabel(/Handle/i).fill(`auditb_${String(Date.now()).slice(-5)}`);
    await pageB.getByLabel(/Password/i).fill('StrongPassword123!');
    await pageB.getByRole('button', { name: /Create account/i }).click();
    await pageB.waitForURL(`${BASE_URL}/`);
    await spaNavigate(pageB, liveHref);
    await captureBothViewports(pageB, 'detail-other-hold');

    // Member A views My Claims, confirms, views My Components and Acquired detail
    await spaNavigate(pageA, '/me/claims');
    await captureBothViewports(pageA, 'my-claims');
    await runAxe(pageA, '/me/claims');

    await pageA.getByRole('button', { name: 'Confirm' }).first().click();
    await pageA.waitForTimeout(600);

    await spaNavigate(pageA, '/me/components');
    await captureBothViewports(pageA, 'my-components');
    await runAxe(pageA, '/me/components');

    await spaNavigate(pageA, liveHref);
    await captureBothViewports(pageA, 'detail-acquired');
  }

  assert.equal(externalRequests.length, 0, `External network requests detected: ${externalRequests.join(', ')}`);
  console.log('Zero external network requests verified across all pages.');
  console.log('Full UI audit & screenshots PASSED.');
} finally {
  await browser.close();
}
