import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const COMPONENTS_DIR = path.resolve(__dirname, '../components');

export const ALLOWED_CATEGORIES = new Set(['navbar', 'footer', 'hero', 'card', 'form', 'other']);
export const MAX_FILE_BYTES = 20 * 1024; // 20 KB
export const MAX_LINE_CHARS = 400;

export const BANNED_PATTERNS = [
  { name: 'eval(', regex: /\beval\s*\(/ },
  { name: 'new Function(', regex: /\bnew\s+Function\s*\(/ },
  { name: 'dangerouslySetInnerHTML', regex: /\bdangerouslySetInnerHTML\b/ },
  { name: 'document.cookie', regex: /\bdocument\.cookie\b/ },
  { name: 'localStorage', regex: /\blocalStorage\b/ },
  { name: 'sessionStorage', regex: /\bsessionStorage\b/ },
  { name: 'fetch(', regex: /\bfetch\s*\(/ },
  { name: 'XMLHttpRequest', regex: /\bXMLHttpRequest\b/ },
  { name: 'WebSocket', regex: /\bWebSocket\b/ },
  { name: 'dynamic import()', regex: /\bimport\s*\(/ },
  { name: 'http(s) import/url', regex: /from\s+['"]https?:\/\// },
  { name: '<script', regex: /<script\b/i },
  { name: 'process.env', regex: /\bprocess\.env\b/ },
  { name: 'atob/btoa', regex: /\b(atob|btoa)\s*\(/ },
];

export const BANNED_COPY_PATTERNS = [
  { name: 'Welcome to', regex: /\bWelcome to\b/i },
  { name: 'Unlock the power of', regex: /\bUnlock the power of\b/i },
  { name: 'Seamless', regex: /\bSeamless\b/i },
  { name: 'Revolutionize', regex: /\bRevolutionize\b/i },
  { name: 'Lorem ipsum', regex: /\bLorem ipsum\b/i },
  { name: 'emoji', regex: /\p{Extended_Pictographic}/u },
];

export function listComponentSlugs() {
  if (!fs.existsSync(COMPONENTS_DIR)) return [];
  return fs
    .readdirSync(COMPONENTS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
}

export async function lintComponent(slug) {
  const errors = [];
  const dir = path.join(COMPONENTS_DIR, slug);

  for (const required of ['Component.jsx', 'README.md', 'meta.json']) {
    const filePath = path.join(dir, required);
    if (!fs.existsSync(filePath)) {
      errors.push(`${slug}: missing required file ${required}`);
      continue;
    }
    const stat = fs.statSync(filePath);
    if (stat.size > MAX_FILE_BYTES) {
      errors.push(`${slug}/${required}: exceeds 20 KB (${stat.size} bytes)`);
    }
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (line.length > MAX_LINE_CHARS) {
        errors.push(`${slug}/${required}:${idx + 1}: line exceeds ${MAX_LINE_CHARS} chars (${line.length})`);
      }
    });
    for (const { name, regex } of BANNED_PATTERNS) {
      if (regex.test(content)) {
        errors.push(`${slug}/${required}: contains banned pattern ${name}`);
      }
    }
    if (required === 'Component.jsx' || required === 'meta.json') {
      for (const { name, regex } of BANNED_COPY_PATTERNS) {
        if (regex.test(content)) {
          errors.push(`${slug}/${required}: contains banned copy/emoji (${name})`);
        }
      }
    }
  }

  // Validate meta.json schema & limits
  const metaPath = path.join(dir, 'meta.json');
  if (fs.existsSync(metaPath)) {
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      if (typeof meta.title !== 'string' || !meta.title.trim() || meta.title.length > 160) {
        errors.push(`${slug}/meta.json: invalid title`);
      } else {
        const words = meta.title.trim().split(/\s+/);
        if (words.length < 2 || words.length > 4) {
          errors.push(`${slug}/meta.json: title should be 2-4 words, got ${words.length} ("${meta.title}")`);
        }
      }
      if (typeof meta.description !== 'string' || !meta.description.trim() || meta.description.length > 5000) {
        errors.push(`${slug}/meta.json: invalid description`);
      }
      if (!ALLOWED_CATEGORIES.has(meta.category)) {
        errors.push(`${slug}/meta.json: invalid category "${meta.category}"`);
      }
      if (!Array.isArray(meta.tags) || meta.tags.length < 2 || meta.tags.length > 4) {
        errors.push(`${slug}/meta.json: tags must have 2-4 items`);
      } else {
        for (const tag of meta.tags) {
          if (typeof tag !== 'string' || !tag.trim() || tag.length > 32 || tag !== tag.toLowerCase()) {
            errors.push(`${slug}/meta.json: invalid lowercase tag "${tag}"`);
          }
        }
      }
    } catch (err) {
      errors.push(`${slug}/meta.json: invalid JSON (${err.message})`);
    }
  }

  // Validate JSX compiles cleanly and imports only react
  const jsxPath = path.join(dir, 'Component.jsx');
  if (fs.existsSync(jsxPath)) {
    const jsx = fs.readFileSync(jsxPath, 'utf8');
    if (!/export\s+default\s+function\b/.test(jsx) && !/export\s+default\b/.test(jsx)) {
      errors.push(`${slug}/Component.jsx: missing default export`);
    }
    const importMatches = [...jsx.matchAll(/import\s+[^;]*?\s+from\s+['"]([^'"]+)['"]/g)];
    for (const m of importMatches) {
      if (m[1] !== 'react') {
        errors.push(`${slug}/Component.jsx: disallowed import "${m[1]}" (only "react" allowed)`);
      }
    }
    try {
      await esbuild.transform(jsx, { loader: 'jsx', jsx: 'automatic' });
    } catch (err) {
      errors.push(`${slug}/Component.jsx: JSX compile error (${err.message})`);
    }
  }

  return errors;
}

async function main() {
  const slugs = listComponentSlugs();
  if (slugs.length === 0) {
    console.error('No component folders found in', COMPONENTS_DIR);
    process.exit(1);
  }
  const allErrors = [];
  for (const slug of slugs) {
    const errs = await lintComponent(slug);
    allErrors.push(...errs);
  }
  if (allErrors.length > 0) {
    console.error('Lint failed:\n' + allErrors.map((e) => `  - ${e}`).join('\n'));
    process.exit(1);
  }
  console.log(`Lint + JSX compile passed for ${slugs.length} components.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
