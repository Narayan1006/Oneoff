import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:5173';

function listZipEntries(buf) {
  // Parse ZIP End of Central Directory / Central Directory headers (PK\x01\x02)
  const names = [];
  let offset = 0;
  while (offset + 46 <= buf.length) {
    const idx = buf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), offset);
    if (idx === -1 || idx + 46 > buf.length) break;
    const nameLen = buf.readUInt16LE(idx + 28);
    const extraLen = buf.readUInt16LE(idx + 30);
    const commentLen = buf.readUInt16LE(idx + 32);
    const nameStart = idx + 46;
    if (nameStart + nameLen <= buf.length) {
      names.push(buf.subarray(nameStart, nameStart + nameLen).toString('utf8'));
    }
    offset = nameStart + nameLen + extraLen + commentLen;
  }
  return names;
}

async function run() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    acceptDownloads: true,
  });
  const page = await context.newPage();

  const ts = Date.now();
  const email = `webtest_${ts}@oneoff.local`;
  const handle = `webtest_${String(ts).slice(-6)}`;

  // 1. Register a fresh member
  await page.goto(`${BASE_URL}/register`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Handle').fill(handle);
  await page.getByLabel('Password').fill('WebFlowPass123!');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL(`${BASE_URL}/`);

  // 2. Open an AVAILABLE component from Live now
  const liveSection = page.locator('section', { has: page.getByRole('heading', { name: 'Live now' }) });
  const cardLinks = liveSection.locator('article a');
  const firstHref = await cardLinks.nth(0).getAttribute('href');
  assert.ok(firstHref, 'Expected at least 1 AVAILABLE component card link in Live now');
  await page.locator(`a[href="${firstHref}"]`).first().click();
  await page.waitForURL(/\/components\/.+/);

  // 3. Place hold, verify active-hold banner with countdown, then Cancel hold -> returns to AVAILABLE
  const holdBtn = page.getByRole('button', { name: /Hold component/i });
  await holdBtn.waitFor();
  await holdBtn.click();

  await page.getByText(/Hold placed for 10 minutes/i).waitFor();
  const banner = page.getByLabel('Active hold banner');
  await banner.waitFor();
  const bannerText = await banner.textContent();
  assert.match(bannerText ?? '', /\d{2}:\d{2}/, `Expected mm:ss countdown in banner, got: ${bannerText}`);
  console.log('BANNER_TEXT:', bannerText?.trim());

  await banner.getByRole('button', { name: /Cancel hold/i }).click();
  await Promise.all([
    page.waitForResponse((res) => res.url().includes('/api/claims/') && res.request().method() === 'DELETE' && res.ok()),
    banner.getByRole('button', { name: /Yes, cancel/i }).click(),
  ]);
  await page.getByText(/Hold cancelled\. Component is available again\./i).waitFor();
  await page.getByRole('link', { name: /Back to drops/i }).click();
  await page.waitForURL(`${BASE_URL}/`);
  await page.locator(`a[href="${firstHref}"]`).first().click();
  await page.waitForURL(/\/components\/.+/);
  await holdBtn.waitFor();
  console.log('CANCEL_RETURNED_TO_AVAILABLE');

  // 4. Re-hold first component, reload page (proving HttpOnly refresh cookie restores session), then test ACTIVE_HOLD_EXISTS
  await holdBtn.click();
  await banner.waitFor();

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByText(`@${handle}`).waitFor();
  await banner.waitFor();
  console.log('RELOAD_SESSION_PERSISTED');

  await page.getByRole('link', { name: /Back to drops/i }).click();
  await page.waitForURL(`${BASE_URL}/`);
  const secondLink = liveSection.locator('article a').first();
  const secondHref = await secondLink.getAttribute('href').catch(() => null);
  if (secondHref && secondHref !== firstHref) {
    await secondLink.click();
    await page.waitForURL(/\/components\/.+/);
    await page.getByRole('button', { name: /Hold component/i }).click();
    await page.getByText(/Active hold exists/i).waitFor();
    const activeLink = page.getByRole('link', { name: /View your active hold/i });
    await activeLink.waitFor();
    assert.equal(await activeLink.getAttribute('href'), '/me/claims');
    console.log('ACTIVE_HOLD_EXISTS_UI_PASS');
  }

  // 5. Confirm the hold from the banner and wait for confirmation to complete
  const [confirmRes] = await Promise.all([
    page.waitForResponse((res) => res.url().includes('/confirm') && res.request().method() === 'POST'),
    banner.getByRole('button', { name: /Confirm/i }).click(),
  ]);
  console.log('CONFIRM_STATUS:', confirmRes.status(), await confirmRes.text());
  assert.ok(confirmRes.ok(), `Confirm failed with HTTP ${confirmRes.status()}`);
  await page.getByRole('link', { name: /My Components/i }).click();
  await page.waitForURL(`${BASE_URL}/me/components`);

  // 5. Download the personalized zip and verify its files
  const downloadBtn = page.getByRole('button', { name: /Download zip/i }).first();
  await downloadBtn.waitFor();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    downloadBtn.click(),
  ]);

  const tmpZip = path.join(os.tmpdir(), `oneoff-web-${ts}.zip`);
  await download.saveAs(tmpZip);
  const zipBuf = fs.readFileSync(tmpZip);
  assert.ok(zipBuf.length > 100, `Expected non-empty zip, got ${zipBuf.length} bytes`);
  assert.equal(zipBuf.subarray(0, 2).toString('utf8'), 'PK', 'Expected PK zip signature');

  const entries = listZipEntries(zipBuf);
  console.log('ZIP_ENTRIES:', entries);
  assert.ok(entries.includes('Component.jsx'), `Missing Component.jsx in ${entries}`);
  assert.ok(entries.includes('README.md'), `Missing README.md in ${entries}`);
  assert.ok(
    entries.some((e) => e.toUpperCase().includes('LICENSE')),
    `Missing license file in ${entries}`,
  );

  fs.unlinkSync(tmpZip);

  // 7. Log out, reload page, and confirm signed-out UI
  await page.getByRole('button', { name: /Sign out/i }).click();
  await page.getByRole('link', { name: /Sign in/i }).waitFor();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('link', { name: /Sign in/i }).waitFor();
  console.log('LOGOUT_AND_RELOAD_SIGNED_OUT');

  await browser.close();
  console.log('WEB_HOLD_FLOW_PASS');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
