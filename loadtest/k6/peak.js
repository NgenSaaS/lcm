import { sleep } from 'k6';
import { login, authGet, checkOk, listPaths } from './lib.js';

export const options = {
  stages: [
    { duration: '2m', target: 60 },
    { duration: '3m', target: 120 },
    { duration: '4m', target: 120 },
    { duration: '1m', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<1500'],
    'http_req_duration{name:/api/app/shell}': ['p(95)<800'],
    checks: ['rate>0.97'],
  },
};

export function setup() {
  return { headers: login() };
}

export default function (data) {
  const path = listPaths[Math.floor(Math.random() * listPaths.length)];
  const name = path.split('?')[0];
  const res = authGet(path, data.headers, { name });
  checkOk(res, name);
  sleep(0.2);
}
