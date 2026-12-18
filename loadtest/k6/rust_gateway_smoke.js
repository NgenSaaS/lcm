/**
 * k6 smoke against Rust strangler gateway (default localhost:8090).
 * Usage: k6 run loadtest/k6/rust_gateway_smoke.js
 */
import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  vus: 5,
  duration: '30s',
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(99)<400'],
  },
};

const BASE = __ENV.BASE_URL || 'http://127.0.0.1:8090';

export default function () {
  const health = http.get(`${BASE}/api/health`);
  check(health, { 'health 200': (r) => r.status === 200 });
  sleep(0.5);
}
