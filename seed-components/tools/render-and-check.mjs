import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { COMPONENTS_DIR, listComponentSlugs } from './lint-components.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../out');
const BASE_URL = process.env.HARNESS_URL || 'http://127.0.0.1:4173';
const ESCAPE_SLUGS = new Set(['02-grouped-dropdown-navbar', '04-mobile-drawer-nav', '21-command-palette']);

// 5x7 pixel bitmap digits 0-9 for crisp contact sheet labels
const DIGITS = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
};

function drawLabelBadge(png, x0, y0, numStr) {
  const scale = 2;
  const padX = 6;
  const padY = 5;
  const w = padX * 2 + numStr.length * 6 * scale - scale;
  const h = padY * 2 + 7 * scale;
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const idx = ((y0 + dy) * png.width + (x0 + dx)) * 4;
      png.data[idx] = 28;
      png.data[idx + 1] = 26;
      png.data[idx + 2] = 20;
      png.data[idx + 3] = 255;
    }
  }
  for (let c = 0; c < numStr.length; c++) {
    const glyph = DIGITS[numStr[c]];
    if (!glyph) continue;
    const gx0 = x0 + padX + c * 6 * scale;
    const gy0 = y0 + padY;
    for (let r = 0; r < 7; r++) {
      for (let col = 0; col < 5; col++) {
        if (glyph[r][col] === '1') {
          for (let sy = 0; sy < scale; sy++) {
            for (let sx = 0; sx < scale; sx++) {
              const idx = ((gy0 + r * scale + sy) * png.width + (gx0 + col * scale + sx)) * 4;
              png.data[idx] = 255;
              png.data[idx + 1] = 241;
              png.data[idx + 2] = 184;
              png.data[idx + 3] = 255;
            }
          }
        }
      }
    }
  }
}

function buildContactSheet(slugs) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const cols = 4;
  const rows = Math.ceil(slugs.length / cols);
  const thumbW = 400;
  const thumbH = 300;
  const gap = 16;
  const pad = 20;
  const sheetW = pad * 2 + cols * thumbW + (cols - 1) * gap;
  const sheetH = pad * 2 + rows * thumbH + (rows - 1) * gap;

  const sheet = new PNG({ width: sheetW, height: sheetH });
  for (let i = 0; i < sheet.data.length; i += 4) {
    sheet.data[i] = 245;
    sheet.data[i + 1] = 244;
    sheet.data[i + 2] = 239;
    sheet.data[i + 3] = 255;
  }

  slugs.forEach((slug, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const destX = pad + col * (thumbW + gap);
    const destY = pad + row * (thumbH + gap);
    const src = PNG.sync.read(fs.readFileSync(path.join(COMPONENTS_DIR, slug, 'preview.png')));

    for (let y = 0; y < thumbH; y++) {
      const sy = Math.min(src.height - 1, Math.floor((y * src.height) / thumbH));
      for (let x = 0; x < thumbW; x++) {
        const sx = Math.min(src.width - 1, Math.floor((x * src.width) / thumbW));
        const sIdx = (sy * src.width + sx) * 4;
        const dIdx = ((destY + y) * sheetW + (destX + x)) * 4;
        sheet.data[dIdx] = src.data[sIdx];
        sheet.data[dIdx + 1] = src.data[sIdx + 1];
        sheet.data[dIdx + 2] = src.data[sIdx + 2];
        sheet.data[dIdx + 3] = 255;
      }
    }
    const numStr = slug.slice(0, 2);
    drawLabelBadge(sheet, destX + 8, destY + 8, numStr);
  });

  const outPath = path.join(OUT_DIR, 'contact-sheet.png');
  fs.writeFileSync(outPath, PNG.sync.write(sheet));
  console.log(`Generated contact sheet: ${outPath} (${sheetW}x${sheetH})`);
}

async function checkKeyboardAndFocus(page, slug) {
  const focusables = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')];
    return nodes.filter((el) => el.offsetParent !== null).length;
  });
  if (focusables === 0) return;

  const steps = Math.min(focusables, 6);
  for (let i = 0; i < steps; i++) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const s = window.getComputedStyle(el);
      return {
        tag: el.tagName,
        outlineStyle: s.outlineStyle,
        outlineWidth: parseFloat(s.outlineWidth) || 0,
        boxShadow: s.boxShadow,
        focusVisible: el.matches(':focus-visible'),
      };
    });
    assert.ok(info, `${slug}: Tab#${i + 1} lost focus to body`);
    const hasOutline = info.outlineStyle !== 'none' && info.outlineWidth >= 2;
    const hasShadow = info.boxShadow !== 'none' && info.boxShadow !== '';
    assert.ok(
      hasOutline || hasShadow,
      `${slug}: Tab#${i + 1} (${info.tag}) missing visible focus style (outline=${info.outlineStyle} ${info.outlineWidth}px, boxShadow=${info.boxShadow})`,
    );
  }

  if (ESCAPE_SLUGS.has(slug)) {
    if (slug === '02-grouped-dropdown-navbar') {
      await page.locator('button[aria-expanded]').first().click();
      await page.keyboard.press('Escape');
      const expanded = await page.locator('button[aria-expanded]').first().getAttribute('aria-expanded');
      assert.equal(expanded, 'false', `${slug}: Esc should close dropdown panel`);
    } else if (slug === '04-mobile-drawer-nav' || slug === '21-command-palette') {
      await page.keyboard.press('Escape');
      const dialogCount = await page.locator('[role="dialog"]').count();
      assert.equal(dialogCount, 0, `${slug}: Esc should close dialog`);
    }
  }
}

async function measureComposition(page, slug) {
  return page.evaluate(() => {
    const scaleEl = document.querySelector('[data-scale]');
    const backdropEl = document.querySelector('[data-backdrop]');
    const compEl = document.querySelector('[data-seed-component]');
    const scale = parseFloat(scaleEl?.getAttribute('data-scale') || '1') || 1;
    const backdrop = backdropEl?.getAttribute('data-backdrop') || '#F5F4EF';

    const targetEl = compEl?.firstElementChild || scaleEl;
    const rect = targetEl ? targetEl.getBoundingClientRect() : { width: 0, height: 0 };
    const widthPct = (rect.width / 1600) * 100;

    const walker = document.createTreeWalker(compEl || document.body, NodeFilter.SHOW_TEXT);
    let minAnyPx = Infinity;
    let minBodyPx = Infinity;
    let maxHeadingPx = 0;
    const microLabels = [];
    let node;
    while ((node = walker.nextNode())) {
      if (!node.nodeValue || !node.nodeValue.trim()) continue;
      const el = node.parentElement;
      if (!el || el.offsetParent === null) continue;
      const style = window.getComputedStyle(el);
      const renderedPx = parseFloat(style.fontSize) * scale;
      if (renderedPx < minAnyPx) minAnyPx = renderedPx;
      const tag = el.tagName;
      if (/^H[1-3]$/.test(tag) && renderedPx > maxHeadingPx) {
        maxHeadingPx = renderedPx;
      }
      const isMicro =
        el.closest('kbd, [aria-hidden="true"]') ||
        style.fontFamily.toLowerCase().includes('mono') ||
        parseFloat(style.fontSize) <= 12.5;
      if (isMicro && renderedPx < 18) {
        microLabels.push(`${node.nodeValue.trim().slice(0, 18)} (${renderedPx.toFixed(1)}px)`);
      } else if (renderedPx < minBodyPx) {
        minBodyPx = renderedPx;
      }
    }
    return {
      widthPct: Number(widthPct.toFixed(1)),
      heightPx: Math.round(rect.height),
      minAnyPx: minAnyPx === Infinity ? 0 : Number(minAnyPx.toFixed(1)),
      minBodyPx: minBodyPx === Infinity ? Number((minAnyPx === Infinity ? 0 : minAnyPx).toFixed(1)) : Number(minBodyPx.toFixed(1)),
      maxHeadingPx: Number(maxHeadingPx.toFixed(1)),
      backdrop,
      microLabels: microLabels.slice(0, 3),
    };
  });
}

async function main() {
  const only = process.env.ONLY_SLUG || '';
  const allSlugs = listComponentSlugs();
  const slugs = only ? allSlugs.filter((s) => s === only) : allSlugs;
  assert.ok(slugs.length > 0, 'No component slugs to process');

  const reportRows = [];
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1600, height: 1200 }, deviceScaleFactor: 1 });
    for (const slug of slugs) {
      const page = await context.newPage();
      const consoleErrors = [];
      const pageErrors = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error' || (msg.type() === 'warning' && /Warning:|React/i.test(msg.text()))) {
          consoleErrors.push(`[${msg.type()}] ${msg.text()}`);
        }
      });
      page.on('pageerror', (err) => pageErrors.push(String(err)));

      await page.goto(`${BASE_URL}/?slug=${encodeURIComponent(slug)}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(150);

      const metrics = await measureComposition(page, slug);
      reportRows.push({ slug, ...metrics });

      const previewPath = path.join(COMPONENTS_DIR, slug, 'preview.png');
      await page.screenshot({ path: previewPath, fullPage: false });
      const stat = fs.statSync(previewPath);
      assert.ok(stat.size <= 5_242_880, `${slug}/preview.png exceeds 5 MB (${stat.size})`);

      const axe = await new AxeBuilder({ page }).analyze();
      const bad = axe.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical' || v.id === 'color-contrast',
      );
      assert.equal(bad.length, 0, `${slug} axe/contrast violations: ${JSON.stringify(bad.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })))}`);

      await checkKeyboardAndFocus(page, slug);

      assert.equal(consoleErrors.length, 0, `${slug} console errors/warnings: ${consoleErrors.join('; ')}`);
      assert.equal(pageErrors.length, 0, `${slug} page errors: ${pageErrors.join('; ')}`);
      console.log(`PASS ${slug} (width=${metrics.widthPct}%, minBody=${metrics.minBodyPx}px, minAny=${metrics.minAnyPx}px, backdrop=${metrics.backdrop}, png=${(stat.size / 1024).toFixed(1)} KB)`);
      await page.close();
    }
  } finally {
    await browser.close();
  }

  console.log('\nCOMPOSITION_SUMMARY=' + JSON.stringify(reportRows));

  if (!only) {
    buildContactSheet(allSlugs);
  }
}

main();
