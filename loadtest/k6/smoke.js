import { sleep } from 'k6';
import { login, authGet, checkOk, listPaths } from './lib.js';

export const options = {
  vus: 5,
  duration: '2m',
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
    checks: ['rate>0.99'],
  },
};

export function setup() {
  return { headers: login() };
}

export default function (data) {
  const path = listPaths[Math.floor(Math.random() * listPaths.length)];
  const res = authGet(path, data.headers);
  checkOk(res, path.split('?')[0]);
  sleep(0.3);
}
