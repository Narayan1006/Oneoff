import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { PNG } from 'pngjs';
import { COMPONENTS_DIR, lintComponent, listComponentSlugs } from './lint-components.mjs';
import {
  MAX_COMPRESSION_RATIO,
  MAX_ZIP_COMPRESSED_BYTES,
  MAX_ZIP_ENTRY_BYTES,
  MAX_ZIP_TOTAL_BYTES,
  ZIPS_DIR,
} from './build-zips.mjs';

const slugs = listComponentSlugs();

test('exactly 24 component folders exist', () => {
  assert.equal(slugs.length, 24, `Expected 24 components, found ${slugs.length}`);
});

for (const slug of slugs) {
  test(`${slug}: structure, meta, banned-pattern linter, and JSX compile`, async () => {
    const errors = await lintComponent(slug);
    assert.deepEqual(errors, [], errors.join('\n'));
  });

  test(`${slug}: preview.png exists and fits image caps`, () => {
    const pngPath = path.join(COMPONENTS_DIR, slug, 'preview.png');
    assert.ok(fs.existsSync(pngPath), `Missing ${pngPath}`);
    const buf = fs.readFileSync(pngPath);
    assert.ok(buf.length <= 5_242_880, `preview.png exceeds 5 MB (${buf.length})`);
    assert.equal(buf[0], 0x89);
    assert.equal(buf[1], 0x50);
    assert.equal(buf[2], 0x4e);
    assert.equal(buf[3], 0x47);
    const decoded = PNG.sync.read(buf);
    assert.ok(decoded.width > 0 && decoded.width <= 4096, `Invalid width ${decoded.width}`);
    assert.ok(decoded.height > 0 && decoded.height <= 4096, `Invalid height ${decoded.height}`);
  });

  test(`${slug}: zip contains only Component.jsx and README.md within ZipValidator caps`, async () => {
    const zipPath = path.join(ZIPS_DIR, `${slug}.zip`);
    assert.ok(fs.existsSync(zipPath), `Missing ${zipPath}`);
    const buf = fs.readFileSync(zipPath);
    assert.ok(buf.length <= MAX_ZIP_COMPRESSED_BYTES, `Zip exceeds 5 MB`);

    const zip = await JSZip.loadAsync(buf);
    const names = Object.keys(zip.files).sort();
    assert.deepEqual(names, ['Component.jsx', 'README.md']);

    let totalUncompressed = 0;
    for (const name of names) {
      const data = await zip.files[name].async('nodebuffer');
      assert.ok(data.length <= MAX_ZIP_ENTRY_BYTES, `${name} exceeds max entry size`);
      totalUncompressed += data.length;
    }
    assert.ok(totalUncompressed <= MAX_ZIP_TOTAL_BYTES, `Total uncompressed exceeds 5 MB`);
    const ratio = totalUncompressed / Math.max(1, buf.length);
    assert.ok(ratio <= MAX_COMPRESSION_RATIO, `Compression ratio ${ratio} exceeds ${MAX_COMPRESSION_RATIO}`);
  });
}
