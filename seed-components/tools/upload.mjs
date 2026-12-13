import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const COMPONENTS_DIR = path.resolve(__dirname, '../components');
const ZIPS_DIR = path.resolve(__dirname, '../out/zips');

function parseArgs(argv) {
  const opts = { dryRun: false, only: '', schedule: false, scheduleCount: 6, allowDuplicateTitles: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--schedule') opts.schedule = true;
    else if (arg === '--allow-duplicate-titles') opts.allowDuplicateTitles = true;
    else if (arg === '--only' && argv[i + 1]) opts.only = argv[++i];
    else if (arg === '--schedule-count' && argv[i + 1]) opts.scheduleCount = Number(argv[++i]) || 6;
  }
  return opts;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function requestWithRetry(url, init, attempt = 0) {
  const res = await fetch(url, init);
  if (res.status === 429 && attempt < 4) {
    const retryAfter = Number(res.headers.get('retry-after')) || 5;
    console.warn(`Rate limited (429) on ${url}; waiting ${retryAfter}s...`);
    await sleep(retryAfter * 1000 + 250);
    return requestWithRetry(url, init, attempt + 1);
  }
  return res;
}

async function login(baseUrl, email, password) {
  const res = await requestWithRetry(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    throw new Error(`Admin login failed with HTTP ${res.status}`);
  }
  const body = await res.json();
  if (!body.accessToken) throw new Error('Login response missing accessToken');
  return body.accessToken;
}

async function fetchExistingTitles(baseUrl, token) {
  const map = new Map();
  let page = 0;
  let totalPages = 1;
  while (page < totalPages) {
    const res = await requestWithRetry(`${baseUrl}/api/components?page=${page}&size=50`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error(`Failed to list existing components: HTTP ${res.status}`);
    const data = await res.json();
    const items = Array.isArray(data.items) ? data.items : Array.isArray(data.content) ? data.content : [];
    for (const item of items) map.set(item.title, item);
    totalPages = typeof data.totalPages === 'number' ? data.totalPages : 1;
    page++;
  }
  const schedRes = await requestWithRetry(`${baseUrl}/api/admin/schedule`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (schedRes.ok) {
    const schedItems = await schedRes.json();
    if (Array.isArray(schedItems)) {
      for (const item of schedItems) map.set(item.title, item);
    }
  }
  return map;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const baseUrl = (process.env.API_BASE_URL || '').replace(/\/+$/, '');
  const email = process.env.ADMIN_EMAIL || '';
  const password = process.env.ADMIN_PASSWORD || '';

  if (!baseUrl || !email || !password) {
    console.error('Missing required env vars: API_BASE_URL, ADMIN_EMAIL, ADMIN_PASSWORD');
    process.exit(1);
  }

  if (!fs.existsSync(COMPONENTS_DIR)) {
    console.error(
      [
        `Components directory not found: ${COMPONENTS_DIR}`,
        'Note: seed-components/components/ and seed-components/out/ are intentionally gitignored and only live on your local workstation.',
        'Expected structure (see seed-components/LAUNCH.md):',
        '  seed-components/components/<slug>/{meta.json,preview.png,Component.jsx,README.md}',
        '  seed-components/out/zips/<slug>.zip',
      ].join('\n'),
    );
    process.exit(1);
  }

  const allDirs = fs
    .readdirSync(COMPONENTS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  const slugs = allDirs.filter((s) => !opts.only || s === opts.only);

  if (slugs.length === 0) {
    console.error(
      opts.only
        ? `No component folder matching --only "${opts.only}" found in ${COMPONENTS_DIR}.`
        : `No component folders found in ${COMPONENTS_DIR}. Expected subdirectories <slug>/{meta.json,preview.png} (see seed-components/LAUNCH.md).`,
    );
    process.exit(1);
  }

  let token = '';
  let existing = new Map();
  if (!opts.dryRun) {
    token = await login(baseUrl, email, password);
    existing = await fetchExistingTitles(baseUrl, token);
  }

  const uploaded = [];
  const summary = { uploaded: 0, skipped: 0, dryRun: 0, failed: 0 };

  for (const slug of slugs) {
    const meta = JSON.parse(fs.readFileSync(path.join(COMPONENTS_DIR, slug, 'meta.json'), 'utf8'));
    const zipPath = path.join(ZIPS_DIR, `${slug}.zip`);
    const imgPath = path.join(COMPONENTS_DIR, slug, 'preview.png');

    if (!fs.existsSync(zipPath) || !fs.existsSync(imgPath)) {
      console.error(`FAIL ${slug}: missing zip or preview.png`);
      summary.failed++;
      continue;
    }

    if (opts.dryRun) {
      console.log(`DRY-RUN ${slug}: "${meta.title}" [${meta.category}] (${meta.tags.join(', ')})`);
      summary.dryRun++;
      continue;
    }

    if (!opts.allowDuplicateTitles && existing.has(meta.title)) {
      console.log(`SKIP ${slug}: "${meta.title}" already exists (id=${existing.get(meta.title).id})`);
      summary.skipped++;
      continue;
    }

    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
    form.append('zip', new Blob([fs.readFileSync(zipPath)], { type: 'application/zip' }), `${slug}.zip`);
    form.append('image', new Blob([fs.readFileSync(imgPath)], { type: 'image/png' }), 'preview.png');

    const res = await requestWithRetry(`${baseUrl}/api/admin/components`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error(`FAIL ${slug}: HTTP ${res.status} — ${errText}`);
      summary.failed++;
      continue;
    }

    const created = await res.json();
    console.log(`UPLOADED ${slug}: id=${created.id} title="${created.title}"`);
    uploaded.push({ slug, id: created.id, title: created.title });
    summary.uploaded++;
  }

  if (opts.schedule && !opts.dryRun && uploaded.length > 0) {
    const dropAt = new Date(Date.now() + 2 * 60 * 1000).toISOString();
    const immediate = uploaded.slice(0, opts.scheduleCount);
    console.log(`\nScheduling first ${immediate.length} components for ${dropAt}:`);
    for (const item of immediate) {
      const res = await requestWithRetry(`${baseUrl}/api/admin/components/${item.id}/schedule`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ dropAt }),
      });
      if (!res.ok) {
        console.error(`  SCHEDULE FAIL ${item.slug}: HTTP ${res.status} — ${await res.text()}`);
      } else {
        const scheduled = await res.json();
        console.log(`  SCHEDULED ${item.slug}: dropAt=${scheduled.dropAt}`);
      }
    }

    if (uploaded.length > opts.scheduleCount) {
      const autoRes = await requestWithRetry(`${baseUrl}/api/admin/schedule/auto-assign`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!autoRes.ok) {
        console.error(`AUTO-ASSIGN FAIL: HTTP ${autoRes.status} — ${await autoRes.text()}`);
      } else {
        const autoData = await autoRes.json();
        console.log('\nAuto-assigned remaining drops (2/day at 20:00 IST):');
        const list = Array.isArray(autoData) ? autoData : autoData.assigned || [];
        for (const row of list) {
          console.log(`  ${row.title || row.id}: dropAt=${row.dropAt}`);
        }
      }
    }
  }

  console.log('\nSummary:', JSON.stringify(summary));
  if (summary.failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
