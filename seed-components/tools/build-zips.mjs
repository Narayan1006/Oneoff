import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { COMPONENTS_DIR, listComponentSlugs } from './lint-components.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ZIPS_DIR = path.resolve(__dirname, '../out/zips');

export const MAX_ZIP_COMPRESSED_BYTES = 5_242_880;
export const MAX_ZIP_ENTRY_BYTES = 1_048_576;
export const MAX_ZIP_TOTAL_BYTES = 5_242_880;
export const MAX_COMPRESSION_RATIO = 50.0;

export async function buildZipForSlug(slug) {
  fs.mkdirSync(ZIPS_DIR, { recursive: true });
  const compDir = path.join(COMPONENTS_DIR, slug);
  const jsxBytes = fs.readFileSync(path.join(compDir, 'Component.jsx'));
  const readmeBytes = fs.readFileSync(path.join(compDir, 'README.md'));

  const zip = new JSZip();
  zip.file('Component.jsx', jsxBytes);
  zip.file('README.md', readmeBytes);

  const zipBuffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const totalUncompressed = jsxBytes.length + readmeBytes.length;
  const ratio = totalUncompressed / Math.max(1, zipBuffer.length);
  if (zipBuffer.length > MAX_ZIP_COMPRESSED_BYTES) {
    throw new Error(`${slug}.zip exceeds max compressed size (${zipBuffer.length})`);
  }
  if (jsxBytes.length > MAX_ZIP_ENTRY_BYTES || readmeBytes.length > MAX_ZIP_ENTRY_BYTES) {
    throw new Error(`${slug}.zip entry exceeds max uncompressed size`);
  }
  if (totalUncompressed > MAX_ZIP_TOTAL_BYTES) {
    throw new Error(`${slug}.zip exceeds max total uncompressed size`);
  }
  if (ratio > MAX_COMPRESSION_RATIO) {
    throw new Error(`${slug}.zip compression ratio ${ratio.toFixed(2)} exceeds ${MAX_COMPRESSION_RATIO}`);
  }

  const outPath = path.join(ZIPS_DIR, `${slug}.zip`);
  fs.writeFileSync(outPath, zipBuffer);
  return { outPath, compressedBytes: zipBuffer.length, uncompressedBytes: totalUncompressed, ratio };
}

async function main() {
  const slugs = listComponentSlugs();
  for (const slug of slugs) {
    const res = await buildZipForSlug(slug);
    console.log(`${slug}.zip: ${res.compressedBytes} B (${res.uncompressedBytes} B raw, ratio ${res.ratio.toFixed(2)}x)`);
  }
  console.log(`Built ${slugs.length} zips in ${ZIPS_DIR}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
