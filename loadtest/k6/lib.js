/**
 * Shared k6 helpers for Logistics CRM load tests.
 * Auth: Bearer token via POST /api/auth/login (skips CSRF).
 */
import http from 'k6/http';
import { check, fail } from 'k6';

export function env(name, fallback) {
  const v = __ENV[name];
  if (v !== undefined && v !== '') return v;
  return fallback;
}

export function baseUrl() {
  return env('BASE_URL', 'http://127.0.0.1:8000').replace(/\/$/, '');
}

export function tenantHeaders() {
  const slug = env('TENANT_SLUG', '');
  if (!slug) return {};
  return { 'X-Tenant-Slug': slug };
}

/**
 * Login and return Authorization header map.
 * Prefers email+password; falls back to email-only if password empty (dev only).
 */
export function login() {
  const base = baseUrl();
  const email = env('LOAD_EMAIL', 'admin@demo.com');
  const password = env('LOAD_PASSWORD', '');
  const body = password ? { email, password } : { email };
  const res = http.post(`${base}/api/auth/login`, JSON.stringify(body), {
    headers: {
      'Content-Type': 'application/json',
      ...tenantHeaders(),
    },
    tags: { name: 'auth_login' },
  });
  const ok = check(res, {
    'login status 200': (r) => r.status === 200,
  });
  if (!ok) {
    fail(`login failed status=${res.status} body=${String(res.body).slice(0, 200)}`);
  }
  let data;
  try {
    data = res.json();
  } catch (e) {
    fail('login response not JSON');
  }
  const token = data.access_token || data.accessToken;
  if (!token) fail('login missing access_token');
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    ...tenantHeaders(),
  };
}

export function authGet(path, headers, tags) {
  return http.get(`${baseUrl()}${path}`, {
    headers,
    tags: tags || { name: path.split('?')[0] },
  });
}

export function authPost(path, headers, payload, tags) {
  return http.post(`${baseUrl()}${path}`, JSON.stringify(payload || {}), {
    headers,
    tags: tags || { name: path },
  });
}

/** Weighted scenario picker — weights sum need not be 100. */
export function pickWeighted(rng, items) {
  // items: [{ w, fn }]
  const total = items.reduce((s, i) => s + i.w, 0);
  let x = rng() * total;
  for (const item of items) {
    x -= item.w;
    if (x <= 0) return item;
  }
  return items[items.length - 1];
}

export function checkOk(res, label) {
  return check(res, {
    [`${label} 2xx`]: (r) => r.status >= 200 && r.status < 300,
  });
}

export const listPaths = [
  '/api/app/shell',
  '/api/clients?limit=100&offset=0',
  '/api/enquiries?limit=100&offset=0',
  '/api/quotations?limit=100&offset=0',
  '/api/invoices?limit=100&offset=0',
  '/api/shipments?limit=100&offset=0',
];
