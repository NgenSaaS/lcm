import { sleep, check } from 'k6';
import {
  login,
  authGet,
  authPost,
  checkOk,
  pickWeighted,
  env,
} from './lib.js';

/**
 * Realistic mix: bootstrap 20% / lists 45% / detail 10% / write 15% / portal 5%.
 * Writes create a minimal enquiry when CREATE_ENQUIRY=1 (default on).
 */
export const options = {
  stages: [
    { duration: '1m', target: 10 },
    { duration: '5m', target: 40 },
    { duration: '5m', target: 40 },
    { duration: '1m', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<1500'],
    checks: ['rate>0.95'],
  },
};

export function setup() {
  const headers = login();
  // Resolve a client id for writes / portal if possible
  const clients = authGet('/api/clients?limit=5&offset=0', headers, { name: '/api/clients' });
  let clientId = null;
  let invoiceId = null;
  try {
    const items = clients.json().items || clients.json() || [];
    if (Array.isArray(items) && items.length) clientId = items[0].id;
  } catch (e) {
    /* ignore */
  }
  const inv = authGet('/api/invoices?limit=5&offset=0', headers, { name: '/api/invoices' });
  try {
    const items = inv.json().items || [];
    if (Array.isArray(items) && items.length) invoiceId = items[0].id;
  } catch (e) {
    /* ignore */
  }
  return { headers, clientId, invoiceId };
}

export default function (data) {
  const rng = Math.random;
  const item = pickWeighted(rng, [
    {
      w: 20,
      run: () => {
        checkOk(authGet('/api/app/shell', data.headers, { name: '/api/app/shell' }), 'shell');
        checkOk(authGet('/api/auth/me', data.headers, { name: '/api/auth/me' }), 'me');
      },
    },
    {
      w: 45,
      run: () => {
        const paths = [
          '/api/clients?limit=100&offset=0',
          '/api/enquiries?limit=100&offset=0',
          '/api/quotations?limit=100&offset=0',
          '/api/invoices?limit=100&offset=0',
          '/api/shipments?limit=100&offset=0',
        ];
        const p = paths[Math.floor(Math.random() * paths.length)];
        checkOk(authGet(p, data.headers, { name: p.split('?')[0] }), 'list');
      },
    },
    {
      w: 10,
      run: () => {
        if (!data.invoiceId) {
          checkOk(authGet('/api/invoices?limit=1&offset=0', data.headers), 'inv-list');
          return;
        }
        checkOk(
          authGet(`/api/invoices/${data.invoiceId}`, data.headers, { name: '/api/invoices/:id' }),
          'inv-detail',
        );
      },
    },
    {
      w: 15,
      run: () => {
        if (env('CREATE_ENQUIRY', '1') !== '1' || !data.clientId) {
          checkOk(authGet('/api/enquiries?limit=20&offset=0', data.headers), 'enq-list');
          return;
        }
        const payload = {
          clientId: data.clientId,
          origin: 'LOADTEST',
          destination: 'LOADTEST',
          mode: 'Sea',
          notes: `k6 load ${Date.now()}`,
        };
        const res = authPost('/api/enquiries', data.headers, payload, { name: '/api/enquiries' });
        // 200/201 ok; 422 means schema drift — still count as soft fail
        check(res, {
          'enquiry write 2xx or 422': (r) =>
            (r.status >= 200 && r.status < 300) || r.status === 422,
        });
      },
    },
    {
      w: 5,
      run: () => {
        // Portal endpoints need portal JWT — staff may get 403; treat as soft check
        const res = authGet('/api/portal/invoices', data.headers, { name: '/api/portal/invoices' });
        check(res, {
          'portal reachable (2xx/401/403)': (r) =>
            (r.status >= 200 && r.status < 300) || r.status === 401 || r.status === 403,
        });
      },
    },
  ]);
  item.run();
  sleep(0.4);
}
