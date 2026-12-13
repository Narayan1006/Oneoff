#!/usr/bin/env node
/**
 * Post-deploy acceptance smoke test for OneOff (zero external dependencies).
 *
 * Required env vars:
 *   SMOKE_BASE_URL (or --base-url https://...)
 *   ADMIN_EMAIL / ADMIN_PASSWORD (or SMOKE_LOGIN_EMAIL / SMOKE_LOGIN_PASSWORD)
 *
 * Optional:
 *   SMOKE_HTTP_URL (or --http-url http://...)  HTTP URL to test redirect -> HTTPS
 *   SMOKE_UPCOMING_ID (or --upcoming-id <uuid>)  Existing UPCOMING component ID
 *   --seed-upcoming                              Upload & clean up a temporary UPCOMING component if none exists
 *   --insecure / SMOKE_INSECURE=1                Allow self-signed certs (e.g. Caddy "tls internal")
 */

import http from 'node:http';
import https from 'node:https';
import { URL } from 'node:url';

function parseArgs(argv) {
  const opts = {
    baseUrl: process.env.SMOKE_BASE_URL || process.env.BASE_URL || '',
    httpUrl: process.env.SMOKE_HTTP_URL || '',
    upcomingId: process.env.SMOKE_UPCOMING_ID || '',
    seedUpcoming: process.env.SMOKE_SEED_UPCOMING === '1',
    insecure: process.env.SMOKE_INSECURE === '1',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--base-url' && argv[i + 1]) {
      opts.baseUrl = argv[++i];
    } else if (arg === '--http-url' && argv[i + 1]) {
      opts.httpUrl = argv[++i];
    } else if (arg === '--upcoming-id' && argv[i + 1]) {
      opts.upcomingId = argv[++i];
    } else if (arg === '--seed-upcoming') {
      opts.seedUpcoming = true;
    } else if (arg === '--insecure') {
      opts.insecure = true;
    } else if (!arg.startsWith('-') && !opts.baseUrl) {
      opts.baseUrl = arg;
    }
  }
  return opts;
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function request(targetUrl, { method = 'GET', headers = {}, body = null, insecure = false } = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const isHttps = parsed.protocol === 'https:';
    const mod = isHttps ? https : http;
    const req = mod.request(
      parsed,
      {
        method,
        headers,
        ...(isHttps ? { rejectUnauthorized: !insecure } : {}),
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    if (body) {
      req.write(body);
    }
    req.end();
  });
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildTinyZip(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const { name, content } of files) {
    const nameBuf = Buffer.from(name, 'utf8');
    const dataBuf = Buffer.from(content, 'utf8');
    const crc = crc32(dataBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    localParts.push(localHeader, nameBuf, dataBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }
  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralDir, eocd]);
}

function buildMultipartBody(boundary, parts) {
  const chunks = [];
  for (const { field, filename, contentType, data } of parts) {
    const disp = filename
      ? `form-data; name="${field}"; filename="${filename}"`
      : `form-data; name="${field}"`;
    const typeLine = contentType ? `Content-Type: ${contentType}\r\n` : '';
    chunks.push(
      Buffer.from(`--${boundary}\r\nContent-Disposition: ${disp}\r\n${typeLine}\r\n`, 'utf8'),
    );
    chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8'));
    chunks.push(Buffer.from('\r\n', 'utf8'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return Buffer.concat(chunks);
}

// Minimal valid 1x1 PNG
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  assert(opts.baseUrl, 'Base URL is required (--base-url https://... or SMOKE_BASE_URL)');
  const base = opts.baseUrl.replace(/\/+$/, '');
  const baseParsed = new URL(base);
  assert(baseParsed.protocol === 'https:', `Base URL must be https:// (got ${base})`);

  const loginEmail = process.env.SMOKE_LOGIN_EMAIL || process.env.ADMIN_EMAIL || '';
  const loginPassword = process.env.SMOKE_LOGIN_PASSWORD || process.env.ADMIN_PASSWORD || '';
  assert(
    loginEmail && loginPassword,
    'Credentials must be set via SMOKE_LOGIN_EMAIL/SMOKE_LOGIN_PASSWORD or ADMIN_EMAIL/ADMIN_PASSWORD',
  );

  // 1. HTTP -> HTTPS redirect
  const httpUrl = opts.httpUrl
    ? opts.httpUrl.replace(/\/+$/, '')
    : `http://${baseParsed.hostname}/api/health`;
  const redirectRes = await request(httpUrl, { insecure: opts.insecure });
  assert(
    [301, 302, 308].includes(redirectRes.status),
    `Expected HTTP->HTTPS redirect (301/302/308) from ${httpUrl}, got ${redirectRes.status}`,
  );
  const location = String(redirectRes.headers.location || '');
  assert(
    location.startsWith('https://'),
    `Expected Location header starting with https:// from ${httpUrl}, got "${location}"`,
  );
  console.log(`PASS: HTTP -> HTTPS redirect (${redirectRes.status} -> ${location})`);

  // 2. Valid cert chain (if !opts.insecure) + /api/health 200 + security headers
  const healthRes = await request(`${base}/api/health`, { insecure: opts.insecure });
  assert(healthRes.status === 200, `Expected GET /api/health 200, got ${healthRes.status}`);
  const h = healthRes.headers;
  assert(h['strict-transport-security'], 'Missing Strict-Transport-Security header');
  const csp = String(h['content-security-policy'] || '');
  assert(csp.includes("frame-ancestors 'none'"), `CSP missing frame-ancestors 'none': ${csp}`);
  assert(
    String(h['x-content-type-options'] || '').toLowerCase() === 'nosniff',
    `Unexpected X-Content-Type-Options: ${h['x-content-type-options']}`,
  );
  assert(h['referrer-policy'], 'Missing Referrer-Policy header');
  console.log(
    `PASS: /api/health 200 + security headers (TLS verified=${!opts.insecure})`,
  );

  // 3. Blocked internal + guessed storage paths return 404
  const blockedPaths = [
    '/actuator/health',
    '/actuator/env',
    '/swagger-ui/index.html',
    '/v3/api-docs',
    '/uploads',
    '/storage',
    '/previews',
    '/public',
    '/data',
    '/files',
    '/00000000-0000-4000-8000-000000000000.jpg',
  ];
  for (const p of blockedPaths) {
    const res = await request(`${base}${p}`, { insecure: opts.insecure });
    assert(res.status === 404, `Expected 404 for ${p}, got ${res.status}`);
  }
  // Hex-only non-UUID filename should not be matched by the UUID deny-list
  const nonUuidRes = await request(`${base}/deadbeefcafe1234.jpg`, { insecure: opts.insecure });
  assert(
    nonUuidRes.status !== 404,
    `Non-UUID hex path /deadbeefcafe1234.jpg was unexpectedly blocked (404)`,
  );
  console.log(
    `PASS: ${blockedPaths.length} blocked paths returned 404; non-UUID hex path returned ${nonUuidRes.status}`,
  );

  // 4. Login + Secure/HttpOnly/SameSite=Strict/Path=/api/auth refresh cookie
  const loginRes = await request(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: loginEmail, password: loginPassword }),
    insecure: opts.insecure,
  });
  assert(loginRes.status === 200, `Expected login 200, got ${loginRes.status}`);
  const setCookies = loginRes.headers['set-cookie'] || [];
  const refreshCookie = setCookies.find((c) => c.startsWith('oneoff_refresh='));
  assert(refreshCookie, 'Login response missing oneoff_refresh Set-Cookie');
  assert(/;\s*Secure\b/i.test(refreshCookie), `Refresh cookie missing Secure: ${refreshCookie}`);
  assert(/;\s*HttpOnly\b/i.test(refreshCookie), `Refresh cookie missing HttpOnly: ${refreshCookie}`);
  assert(
    /;\s*SameSite=Strict\b/i.test(refreshCookie),
    `Refresh cookie missing SameSite=Strict: ${refreshCookie}`,
  );
  assert(
    /;\s*Path=\/api\/auth\b/i.test(refreshCookie),
    `Refresh cookie missing Path=/api/auth: ${refreshCookie}`,
  );
  const { accessToken } = JSON.parse(loginRes.body);
  assert(accessToken, 'Login response missing accessToken');
  console.log('PASS: Login succeeded and oneoff_refresh cookie carries Secure, HttpOnly, SameSite=Strict, Path=/api/auth');

  // 5. Anonymous request to UPCOMING component preview returns 404
  let upcomingId = opts.upcomingId;
  let seededTempId = null;
  if (!upcomingId) {
    const listRes = await request(`${base}/api/components?page=0&size=50`, {
      insecure: opts.insecure,
    });
    assert(listRes.status === 200, `Expected GET /api/components 200, got ${listRes.status}`);
    const listJson = JSON.parse(listRes.body);
    const items = Array.isArray(listJson) ? listJson : listJson.items || listJson.content || [];
    const found = items.find((item) => item.status === 'UPCOMING');
    if (found) {
      upcomingId = found.id;
    } else if (opts.seedUpcoming) {
      const boundary = `----OneOffSmoke${Date.now()}`;
      const zipBuf = buildTinyZip([
        {
          name: 'Component.jsx',
          content: 'export default function SmokeCard() { return <div>Smoke</div>; }\n',
        },
        { name: 'README.md', content: '# Smoke\n' },
      ]);
      const futureDropAt = new Date(Date.now() + 3600 * 1000).toISOString();
      const body = buildMultipartBody(boundary, [
        {
          field: 'metadata',
          contentType: 'application/json',
          data: JSON.stringify({
            title: `Smoke Upcoming ${Date.now()}`,
            description: 'Temporary smoke check component',
            category: 'card',
            tags: ['smoke'],
            dropAt: futureDropAt,
          }),
        },
        {
          field: 'image',
          filename: 'preview.png',
          contentType: 'image/png',
          data: TINY_PNG,
        },
        {
          field: 'zip',
          filename: 'source.zip',
          contentType: 'application/zip',
          data: zipBuf,
        },
      ]);
      const createRes = await request(`${base}/api/admin/components`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': String(body.length),
        },
        body,
        insecure: opts.insecure,
      });
      assert(
        createRes.status === 201 || createRes.status === 200,
        `Failed to seed temporary UPCOMING component (${createRes.status}): ${createRes.body}`,
      );
      const created = JSON.parse(createRes.body);
      upcomingId = created.id;
      seededTempId = created.id;
    }
  }
  assert(
    upcomingId,
    'No UPCOMING component found to verify hidden preview; pass --upcoming-id <uuid> or --seed-upcoming',
  );

  try {
    const anonUpcomingPreview = await request(`${base}/api/components/${upcomingId}/preview`, {
      insecure: opts.insecure,
    });
    assert(
      anonUpcomingPreview.status === 404,
      `Expected anonymous UPCOMING preview to return 404, got ${anonUpcomingPreview.status}`,
    );
    console.log(`PASS: Anonymous UPCOMING preview (${upcomingId}) returned 404`);
  } finally {
    if (seededTempId) {
      await request(`${base}/api/admin/components/${seededTempId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
        insecure: opts.insecure,
      });
    }
  }

  // 6. Spoofed X-Forwarded-For must NOT bypass login rate limit
  let got429 = false;
  for (let i = 1; i <= 15; i += 1) {
    const badLogin = await request(`${base}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': `198.51.100.${i}`,
      },
      body: JSON.stringify({
        email: `smoke-ratelimit-${Date.now()}@example.com`,
        password: 'wrong-password-123',
      }),
      insecure: opts.insecure,
    });
    if (badLogin.status === 429) {
      got429 = true;
      console.log(`PASS: Login rate limiter triggered 429 on attempt ${i} despite rotating X-Forwarded-For`);
      break;
    }
  }
  assert(got429, 'Expected 429 Too Many Requests when sending repeated invalid logins with spoofed X-Forwarded-For');

  console.log('ALL POST-DEPLOY SMOKE CHECKS PASSED.');
}

main().catch((err) => {
  console.error(`SMOKE CHECK FAILED: ${err.message}`);
  process.exit(1);
});
