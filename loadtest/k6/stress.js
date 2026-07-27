import { sleep } from 'k6';
import { login, authGet, checkOk, listPaths } from './lib.js';

/**
 * Stress: ramp until saturation. Expect threshold failures — document break point in report.
 * Abort criteria: operator stops when 5xx dominate or host unhealthy.
 */
export const options = {
  stages: [
    { duration: '2m', target: 50 },
    { duration: '2m', target: 100 },
    { duration: '2m', target: 150 },
    { duration: '2m', target: 200 },
    { duration: '2m', target: 250 },
    { duration: '2m', target: 0 },
  ],
  thresholds: {
    // Intentionally loose — goal is to find break point, not pass CI
    http_req_failed: ['rate<0.5'],
  },
};

export function setup() {
  return { headers: login() };
}

export default function (data) {
  const path = listPaths[Math.floor(Math.random() * listPaths.length)];
  const res = authGet(path, data.headers);
  checkOk(res, 'stress');
  sleep(0.05);
}
