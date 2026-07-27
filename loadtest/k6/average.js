import { sleep } from 'k6';
import { login, authGet, checkOk, listPaths } from './lib.js';

export const options = {
  stages: [
    { duration: '2m', target: 20 },
    { duration: '5m', target: 50 },
    { duration: '6m', target: 50 },
    { duration: '2m', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:/api/app/shell}': ['p(95)<400'],
    'http_req_duration{name:/api/clients}': ['p(95)<800'],
    'http_req_duration{name:/api/enquiries}': ['p(95)<800'],
    checks: ['rate>0.99'],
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
  sleep(0.5);
}
