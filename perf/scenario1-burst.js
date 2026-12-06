import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://backend:8080';
const USER_PASSWORD = __ENV.LOADTEST_USER_PASSWORD || 'LoadTestPassword123!';
const ADMIN_EMAIL = __ENV.ADMIN_EMAIL || 'admin@oneoff.local';
const ADMIN_PASSWORD = __ENV.ADMIN_PASSWORD || 'StrongLocalAdminPassword123!';
const RUN_NAME = __ENV.RUN_NAME || 'scenario1-run1';

const success201 = new Counter('hold_success_201');
const conflict409 = new Counter('hold_conflict_409');
const lock503 = new Counter('hold_lock_503');
const ratelimit429 = new Counter('hold_ratelimit_429');
const otherStatus = new Counter('hold_other_status');

export const options = {
  scenarios: {
    burst: {
      executor: 'per-vu-iterations',
      vus: 100,
      iterations: 1,
      maxDuration: '30s',
    },
  },
  thresholds: {
    hold_success_201: ['count==1'],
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

  const compRes = http.get(`${BASE_URL}/api/components?status=AVAILABLE&size=1`);
  const componentId = compRes.json('content.0.id');

  const tokens = [];
  for (let i = 0; i < 100; i++) {
    const res = http.post(
      `${BASE_URL}/api/auth/login`,
      JSON.stringify({ email: `loaduser${i}@oneoff.local`, password: USER_PASSWORD }),
      { headers: { 'Content-Type': 'application/json' } }
    );
    tokens.push(res.json('accessToken'));
  }
  return { componentId, tokens };
}

export default function (data) {
  const token = data.tokens[(__VU - 1) % data.tokens.length];
  const res = http.post(`${BASE_URL}/api/components/${data.componentId}/holds`, null, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (res.status === 201) {
    success201.add(1);
  } else if (res.status === 409) {
    conflict409.add(1);
  } else if (res.status === 503) {
    lock503.add(1);
  } else if (res.status === 429) {
    ratelimit429.add(1);
  } else {
    otherStatus.add(1);
  }

  check(res, {
    'status is 201 or 409 or 503': (r) => r.status === 201 || r.status === 409 || r.status === 503,
  });
}

export function handleSummary(data) {
  return {
    [`/results/${RUN_NAME}.json`]: JSON.stringify(data, null, 2),
  };
}
