import http from 'k6/http';
import { check } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://backend:8080';
const RUN_NAME = __ENV.RUN_NAME || 'scenario2-run1';

export const options = {
  vus: 50,
  duration: '2m',
  thresholds: {
    http_req_failed: ['rate<0.01'],
  },
};

export function setup() {
  const res = http.get(`${BASE_URL}/api/components?size=20`);
  const ids = res.json('content').map((c) => c.id);
  return { ids };
}

export default function (data) {
  const listRes = http.get(`${BASE_URL}/api/components?page=0&size=20`);
  check(listRes, { 'list 200': (r) => r.status === 200 });

  const id = data.ids[(__VU + __ITER) % data.ids.length];
  const prevRes = http.get(`${BASE_URL}/api/components/${id}/preview`);
  check(prevRes, { 'preview 200': (r) => r.status === 200 });
}

export function handleSummary(data) {
  return {
    [`/results/${RUN_NAME}.json`]: JSON.stringify(data, null, 2),
  };
}
