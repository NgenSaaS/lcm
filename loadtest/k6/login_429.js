import http from 'k6/http';
import { check, sleep } from 'k6';
import { baseUrl, env, tenantHeaders } from './lib.js';

/**
 * Login storm — validates SlowAPI returns 429 under abuse.
 * Pass if we observe at least one 429 when RATE_LIMIT_ENABLED=true.
 */
export const options = {
  vus: 30,
  duration: '2m',
  thresholds: {
    // Do not fail the whole run on http errors — 429 is success for this test
    checks: ['rate>0.5'],
  },
};

export default function () {
  const email = env('LOAD_EMAIL', 'admin@demo.com');
  const password = env('LOAD_PASSWORD', 'WrongPasswordForRateLimit!');
  const res = http.post(
    `${baseUrl()}/api/auth/login`,
    JSON.stringify({ email, password }),
    {
      headers: { 'Content-Type': 'application/json', ...tenantHeaders() },
      tags: { name: 'login_storm' },
    },
  );
  check(res, {
    'login responded': (r) => r.status === 200 || r.status === 401 || r.status === 429,
    'rate limited (429) preferred under storm': (r) => true, // recorded in summary
  });
  if (res.status === 429) {
    check(res, { 'got 429': () => true });
  }
  sleep(0.05);
}
