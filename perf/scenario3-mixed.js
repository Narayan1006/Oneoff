import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://backend:8080';
const USER_PASSWORD = __ENV.LOADTEST_USER_PASSWORD || 'LoadTestPassword123!';
const ADMIN_EMAIL = __ENV.ADMIN_EMAIL || 'admin@oneoff.local';
const ADMIN_PASSWORD = __ENV.ADMIN_PASSWORD || 'StrongLocalAdminPassword123!';
const RUN_NAME = __ENV.RUN_NAME || 'scenario3-run1';

const status2xx = new Counter('mixed_status_2xx');
const status409 = new Counter('mixed_status_409');
const status503 = new Counter('mixed_status_503');
const status429 = new Counter('mixed_status_429');

export const options = {
  vus: 50,
  duration: '2m',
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

  const compRes = http.get(`${BASE_URL}/api/components?status=AVAILABLE&size=20`);
  const componentIds = compRes.json('content').map((c) => c.id);

  const tokens = [];
  for (let i = 0; i < 50; i++) {
    const res = http.post(
      `${BASE_URL}/api/auth/login`,
      JSON.stringify({ email: `loaduser${i}@oneoff.local`, password: USER_PASSWORD }),
      { headers: { 'Content-Type': 'application/json' } }
    );
    tokens.push(res.json('accessToken'));
  }
  return { componentIds, tokens };
}

function track(res) {
  if (res.status >= 200 && res.status < 300) status2xx.add(1);
  else if (res.status === 409) status409.add(1);
  else if (res.status === 503) status503.add(1);
  else if (res.status === 429) status429.add(1);
}

export default function (data) {
  const token = data.tokens[(__VU - 1) % data.tokens.length];
  const compId = data.componentIds[Math.floor(Math.random() * data.componentIds.length)];

  const holdRes = http.post(`${BASE_URL}/api/components/${compId}/holds`, null, {
    headers: { Authorization: `Bearer ${token}` },
  });
  track(holdRes);
  check(holdRes, { 'hold no 500': (r) => r.status < 500 || r.status === 503 });

  if (holdRes.status === 201) {
    const claimId = holdRes.json('id');
    if (Math.random() < 0.5) {
      const confRes = http.post(`${BASE_URL}/api/claims/${claimId}/confirm`, null, {
        headers: {
          Authorization: `Bearer ${token}`,
          'Idempotency-Key': `k6-${__VU}-${__ITER}-${claimId}`.slice(0, 64),
        },
      });
      track(confRes);
      check(confRes, { 'confirm no 500': (r) => r.status < 500 || r.status === 503 });
    } else {
      const delRes = http.del(`${BASE_URL}/api/claims/${claimId}`, null, {
        headers: { Authorization: `Bearer ${token}` },
      });
      track(delRes);
      check(delRes, { 'cancel no 500': (r) => r.status < 500 || r.status === 503 });
    }
  }
}

export function handleSummary(data) {
  return {
    [`/results/${RUN_NAME}.json`]: JSON.stringify(data, null, 2),
  };
}
