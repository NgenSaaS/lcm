import { sleep } from 'k6';
import { login, authGet, checkOk, listPaths, env } from './lib.js';

const soakDuration = env('SOAK_DURATION', '2h');

export const options = {
  stages: [
    { duration: '5m', target: 35 },
    { duration: soakDuration, target: 35 },
    { duration: '5m', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<1200'],
    checks: ['rate>0.98'],
  },
};

export function setup() {
  return { headers: login() };
}

export default function (data) {
  const path = listPaths[Math.floor(Math.random() * listPaths.length)];
  const res = authGet(path, data.headers);
  checkOk(res, 'soak');
  sleep(1);
}
