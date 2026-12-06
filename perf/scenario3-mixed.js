import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://backend:8080';
const ADMIN_EMAIL = __ENV.ADMIN_EMAIL || 'admin@oneoff.local';
const ADMIN_PASSWORD = __ENV.ADMIN_PASSWORD || 'StrongLocalAdminPassword123!';
const RUN_NAME = __ENV.RUN_NAME || 'scenario3-run1';

const hold201 = new Counter('mixed_hold_201');
const confirm200 = new Counter('mixed_confirm_200');
const cancel200 = new Counter('mixed_cancel_200');
const err409Unavail = new Counter('mixed_409_component_unavailable');
const err409ActiveHold = new Counter('mixed_409_active_hold');
const err409Quota = new Counter('mixed_409_quota');
const err409Expired = new Counter('mixed_409_hold_expired');
const err409Other = new Counter('mixed_409_other');
const status503 = new Counter('mixed_status_503');
const status429 = new Counter('mixed_status_429');

let cachedAvailable = [];

export const options = {
  scenarios: {
    mixed: {
      executor: 'constant-vus',
      vus: 50,
      duration: '2m',
      exec: 'mixedWorker',
    },
    replenisher: {
      executor: 'constant-arrival-rate',
      rate: 1,
      timeUnit: '1s',
      duration: '2m',
      preAllocatedVUs: 1,
      maxVUs: 2,
      exec: 'replenishWorker',
    },
  },
};

export function setup() {
  const adminLogin = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  const adminToken = adminLogin.json('accessToken');
  http.post(`${BASE_URL}/api/loadtest/reset`, null, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });

  const tokRes = http.get(`${BASE_URL}/api/loadtest/tokens?count=4000`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  const tokens = tokRes.json();
  return { tokens, adminToken };
}

function trackError(res) {
  if (res.status === 409) {
    let code = '';
    try { code = res.json('code') || ''; } catch (e) {}
    if (code === 'COMPONENT_UNAVAILABLE') err409Unavail.add(1);
    else if (code === 'ACTIVE_HOLD_EXISTS') err409ActiveHold.add(1);
    else if (code === 'QUOTA_EXCEEDED') err409Quota.add(1);
    else if (code === 'HOLD_EXPIRED') err409Expired.add(1);
    else err409Other.add(1);
  } else if (res.status === 503) {
    status503.add(1);
  } else if (res.status === 429) {
    status429.add(1);
  }
}

export function replenishWorker(data) {
  http.post(`${BASE_URL}/api/loadtest/replenish?count=50`, null, {
    headers: { Authorization: `Bearer ${data.adminToken}` },
  });
}

export function mixedWorker(data) {
  const token = data.tokens[(__VU - 1 + __ITER * 50) % data.tokens.length];

  if (cachedAvailable.length === 0 || __ITER % 5 === 0) {
    const listRes = http.get(`${BASE_URL}/api/components?status=AVAILABLE&size=50`);
    if (listRes.status === 200) {
      cachedAvailable = (listRes.json('content') || []).map((c) => c.id);
    }
  }

  if (cachedAvailable.length === 0) {
    sleep(0.05);
    return;
  }

  // 15% deliberate hot-component contention (top 2), 85% random AVAILABLE from pool
  let idx;
  if (Math.random() < 0.15) {
    idx = Math.floor(Math.random() * Math.min(2, cachedAvailable.length));
  } else {
    idx = Math.floor(Math.random() * cachedAvailable.length);
  }
  const compId = cachedAvailable[idx];

  const holdRes = http.post(`${BASE_URL}/api/components/${compId}/holds`, null, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (holdRes.status === 201) {
    hold201.add(1);
    const claimId = holdRes.json('id');
    const r = Math.random();
    if (r < 0.75) {
      const delRes = http.del(`${BASE_URL}/api/claims/${claimId}`, null, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (delRes.status === 200) cancel200.add(1);
      else trackError(delRes);
      check(delRes, { 'cancel no 500': (res) => res.status < 500 || res.status === 503 });
    } else if (r < 0.90) {
      const confRes = http.post(`${BASE_URL}/api/claims/${claimId}/confirm`, null, {
        headers: {
          Authorization: `Bearer ${token}`,
          'Idempotency-Key': `k6-${__VU}-${__ITER}-${claimId}`.slice(0, 64),
        },
      });
      if (confRes.status === 200) {
        confirm200.add(1);
        cachedAvailable.splice(idx, 1);
      } else {
        trackError(confRes);
      }
      check(confRes, { 'confirm no 500': (res) => res.status < 500 || res.status === 503 });
    }
  } else {
    trackError(holdRes);
    // Remove contended/unavailable component from local cache so next iteration stays productive
    cachedAvailable.splice(idx, 1);
  }
  check(holdRes, { 'hold no 500': (res) => res.status < 500 || res.status === 503 });
  sleep(0.25);
}

export function handleSummary(data) {
  return {
    [`/results/${RUN_NAME}.json`]: JSON.stringify(data, null, 2),
  };
}
