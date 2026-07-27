import { sleep } from 'k6';
import { login, authGet, checkOk, listPaths } from './lib.js';

export const options = {
  stages: [
    { duration: '1m', target: 10 },
    { duration: '30s', target: 200 },
    { duration: '2m', target: 200 },
    { duration: '2m', target: 10 },
    { duration: '2m', target: 0 },
  ],
  thresholds: {
    // Spike may trip rate limits — allow higher fail rate; watch 5xx separately in report
    http_req_failed: ['rate<0.15'],
    http_req_duration: ['p(95)<3000'],
  },
};

export function setup() {
  return { headers: login() };
}

export default function (data) {
  const path = listPaths[Math.floor(Math.random() * listPaths.length)];
  const res = authGet(path, data.headers);
  checkOk(res, 'spike');
  sleep(0.1);
}
