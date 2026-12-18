/**
 * Shared k6 helpers for Logistics CRM load tests.
 * Auth: Bearer token via POST /api/auth/login (skips CSRF).
 * Multi-tenant: prefer Host-scoped base URL (prod posture) over X-Tenant-Slug.
 */
import http from 'k6/http';
import { check, fail } from 'k6';

export function env(name, fallback) {
  const v = __ENV[name];
  if (v !== undefined && v !== '') return v;
  return fallback;
}

export function baseUrl() {
  return env('BASE_URL', 'http://127.0.0.1:8080').replace(/\/$/, '');
}

/** Comma-separated tenant slugs (default alpha,bravo,charlie). */
export function tenantSlugs() {
  return env('TENANTS', 'alpha,bravo,charlie')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function rootDomain() {
  return env('ROOT_DOMAIN', 'exphosted.com');
}

export function httpsPort() {
  return env('WEB_HTTPS_PORT', '8443');
}

/**
 * Host-scoped tenant URL: https://{slug}.{ROOT_DOMAIN}:{port}
 * Override with BASE_URL_{SLUG} (e.g. BASE_URL_ALPHA) or global BASE_URL when TENANTS=1.
 */
export function tenantBaseUrl(slug) {
  const key = `BASE_URL_${String(slug).toUpperCase().replace(/-/g, '_')}`;
  const override = env(key, '');
  if (override) return override.replace(/\/$/, '');
  const port = httpsPort();
  const host = `${slug}.${rootDomain()}`;
  if (port === '443' || port === '') return `https://${host}`;
  return `https://${host}:${port}`;
}

export function tenantHeaders(slug) {
  // Prefer Host tenancy; optional X-Tenant-Slug for local/dev when FORCE_TENANT_HEADER=1
  if (env('FORCE_TENANT_HEADER', '') === '1' && slug) {
    return { 'X-Tenant-Slug': slug };
  }
  const legacy = env('TENANT_SLUG', '');
  if (legacy) return { 'X-Tenant-Slug': legacy };
  return {};
}

export function staffPassword(slug) {
  return env('DEMO_STAFF_PASSWORD', env('LOAD_STAFF_PASSWORD', 'demo'));
}

export function adminPassword(slug) {
  return env(
    'DEMO_TENANT_ADMIN_PASSWORD',
    env('LOAD_ADMIN_PASSWORD', 'Demo#Verify2026!'),
  );
}

export function portalPassword(slug) {
  return env('DEMO_PORTAL_PASSWORD', env('LOAD_PORTAL_PASSWORD', 'Demo#Portal2026!'));
}

/** Persona credentials for a tenant slug. */
export function personaCreds(slug, persona) {
  const p = String(persona || 'sales').toLowerCase();
  if (p === 'portal') {
    return {
      email: env(`PORTAL_EMAIL_${slug.toUpperCase()}`, `portal@${slug}.demo`),
      password: portalPassword(slug),
      persona: 'portal',
    };
  }
  if (p === 'admin') {
    return {
      email: env(`ADMIN_EMAIL_${slug.toUpperCase()}`, `admin@${slug}.demo`),
      password: adminPassword(slug),
      persona: 'admin',
    };
  }
  if (p === 'boss') {
    return {
      email: env(`BOSS_EMAIL_${slug.toUpperCase()}`, `boss@${slug}.demo`),
      password: staffPassword(slug),
      persona: 'boss',
    };
  }
  return {
    email: env(`SALES_EMAIL_${slug.toUpperCase()}`, `sales@${slug}.demo`),
    password: staffPassword(slug),
    persona: 'sales',
  };
}

/**
 * Login against an explicit base URL; return headers + metadata.
 * @param {{ base?: string, email?: string, password?: string, slug?: string, persona?: string, failOnError?: boolean }} opts
 */
export function loginAs(opts = {}) {
  const slug = opts.slug || '';
  const base = (opts.base || (slug ? tenantBaseUrl(slug) : baseUrl())).replace(/\/$/, '');
  const persona = opts.persona || 'admin';
  const creds =
    opts.email != null
      ? { email: opts.email, password: opts.password || '', persona }
      : personaCreds(slug || 'default', persona);
  const email = opts.email != null ? opts.email : creds.email;
  const password = opts.password != null ? opts.password : creds.password;
  const failOnError = opts.failOnError !== false;

  const body = password ? { email, password } : { email };
  const tags = {
    name: 'auth_login',
    tenant: slug || 'default',
    persona: creds.persona || persona,
  };
  const res = http.post(`${base}/api/auth/login`, JSON.stringify(body), {
    headers: {
      'Content-Type': 'application/json',
      ...tenantHeaders(slug),
    },
    tags,
  });
  const ok = check(res, {
    'login status 200': (r) => r.status === 200,
  });
  if (!ok) {
    const msg = `login failed base=${base} email=${email} status=${res.status} body=${String(res.body).slice(0, 200)}`;
    if (failOnError) fail(msg);
    return { ok: false, status: res.status, base, slug, persona: creds.persona || persona };
  }
  let data;
  try {
    data = res.json();
  } catch (e) {
    if (failOnError) fail('login response not JSON');
    return { ok: false, status: res.status, base, slug, persona: creds.persona || persona };
  }
  const token = data.access_token || data.accessToken;
  if (!token) {
    if (failOnError) fail('login missing access_token');
    return { ok: false, status: res.status, base, slug, persona: creds.persona || persona };
  }
  return {
    ok: true,
    base,
    slug,
    persona: creds.persona || persona,
    email,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...tenantHeaders(slug),
    },
  };
}

/**
 * Login and return Authorization header map (legacy single-tenant).
 * Prefers email+password; falls back to email-only if password empty (dev only).
 */
export function login() {
  const base = baseUrl();
  const email = env('LOAD_EMAIL', 'admin@demo.com');
  const password = env('LOAD_PASSWORD', '');
  const session = loginAs({
    base,
    email,
    password,
    slug: env('TENANT_SLUG', ''),
    persona: 'admin',
  });
  return session.headers;
}

export function authGet(path, headers, tags, base) {
  const b = (base || baseUrl()).replace(/\/$/, '');
  return http.get(`${b}${path}`, {
    headers,
    tags: tags || { name: path.split('?')[0] },
  });
}

export function authPost(path, headers, payload, tags, base) {
  const b = (base || baseUrl()).replace(/\/$/, '');
  return http.post(`${b}${path}`, JSON.stringify(payload || {}), {
    headers,
    tags: tags || { name: path },
  });
}

/** Weighted scenario picker — weights sum need not be 100. */
export function pickWeighted(rng, items) {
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

export const staffListPaths = [
  '/api/app/shell',
  '/api/auth/me',
  '/api/clients?limit=100&offset=0',
  '/api/enquiries?limit=100&offset=0',
  '/api/quotations?limit=100&offset=0',
  '/api/invoices?limit=100&offset=0',
  '/api/shipments?limit=100&offset=0',
  '/api/analytics/dashboard',
  '/api/analytics/reports',
];

export const portalListPaths = [
  '/api/auth/me',
  '/api/portal/reports/data',
  '/api/portal/shipments',
  '/api/portal/enquiries',
  '/api/portal/quotations',
  '/api/portal/invoices',
];

/**
 * Run one staff VU iteration (weighted).
 * @param {{ headers: object, base: string, slug: string, persona: string, clientId?: string }} session
 */
export function runStaffIteration(session) {
  const tags = { tenant: session.slug, persona: session.persona || 'staff' };
  const item = pickWeighted(Math.random, [
    {
      w: 20,
      run: () => {
        checkOk(
          authGet('/api/app/shell', session.headers, { name: '/api/app/shell', ...tags }, session.base),
          'shell',
        );
        checkOk(
          authGet('/api/auth/me', session.headers, { name: '/api/auth/me', ...tags }, session.base),
          'me',
        );
      },
    },
    {
      w: 50,
      run: () => {
        const paths = [
          '/api/clients?limit=100&offset=0',
          '/api/enquiries?limit=100&offset=0',
          '/api/quotations?limit=100&offset=0',
          '/api/invoices?limit=100&offset=0',
          '/api/shipments?limit=100&offset=0',
        ];
        const p = paths[Math.floor(Math.random() * paths.length)];
        checkOk(
          authGet(p, session.headers, { name: p.split('?')[0], ...tags }, session.base),
          'list',
        );
      },
    },
    {
      w: 15,
      run: () => {
        checkOk(
          authGet(
            '/api/analytics/dashboard',
            session.headers,
            { name: '/api/analytics/dashboard', ...tags },
            session.base,
          ),
          'dashboard',
        );
      },
    },
    {
      w: 15,
      run: () => {
        if (env('CREATE_ENQUIRY', '1') !== '1' || !session.clientId) {
          checkOk(
            authGet(
              '/api/enquiries?limit=20&offset=0',
              session.headers,
              { name: '/api/enquiries', ...tags },
              session.base,
            ),
            'enq-list',
          );
          return;
        }
        const payload = {
          clientId: session.clientId,
          origin: 'LOADTEST',
          destination: 'LOADTEST',
          mode: 'Sea',
          notes: `k6 multi ${session.slug} ${Date.now()}`,
        };
        const res = authPost(
          '/api/enquiries',
          session.headers,
          payload,
          { name: '/api/enquiries', ...tags },
          session.base,
        );
        check(res, {
          'enquiry write 2xx or 422': (r) =>
            (r.status >= 200 && r.status < 300) || r.status === 422,
        });
      },
    },
  ]);
  item.run();
}

/**
 * Run one portal VU iteration (KPI + lists).
 * @param {{ headers: object, base: string, slug: string }} session
 */
export function runPortalIteration(session) {
  const tags = { tenant: session.slug, persona: 'portal' };
  const item = pickWeighted(Math.random, [
    {
      w: 25,
      run: () => {
        checkOk(
          authGet('/api/auth/me', session.headers, { name: '/api/auth/me', ...tags }, session.base),
          'portal-me',
        );
        checkOk(
          authGet(
            '/api/portal/reports/data',
            session.headers,
            { name: '/api/portal/reports/data', ...tags },
            session.base,
          ),
          'portal-kpi',
        );
        checkOk(
          authGet(
            '/api/portal/shipments',
            session.headers,
            { name: '/api/portal/shipments', ...tags },
            session.base,
          ),
          'portal-shipments',
        );
      },
    },
    {
      w: 75,
      run: () => {
        const paths = [
          '/api/portal/enquiries',
          '/api/portal/quotations',
          '/api/portal/invoices',
          '/api/portal/shipments',
          '/api/portal/reports/data',
        ];
        const p = paths[Math.floor(Math.random() * paths.length)];
        checkOk(authGet(p, session.headers, { name: p, ...tags }, session.base), 'portal-list');
      },
    },
  ]);
  item.run();
}

/**
 * Setup helper: login staff+portal for each tenant; resolve a clientId for writes.
 */
export function setupMultiTenantSessions(staffPersona) {
  const persona = staffPersona || env('STAFF_PERSONA', 'sales');
  const sessions = {};
  for (const slug of tenantSlugs()) {
    const base = tenantBaseUrl(slug);
    const staff = loginAs({ slug, base, persona });
    let clientId = null;
    try {
      const clients = authGet(
        '/api/clients?limit=5&offset=0',
        staff.headers,
        { name: '/api/clients', tenant: slug, persona },
        base,
      );
      const items = clients.json().items || clients.json() || [];
      if (Array.isArray(items) && items.length) clientId = items[0].id;
    } catch (e) {
      /* ignore */
    }
    const portal = loginAs({ slug, base, persona: 'portal' });
    sessions[slug] = {
      base,
      slug,
      staff: { ...staff, clientId },
      portal,
    };
  }
  return sessions;
}

/** Health probe for campaign gate. */
export function healthReady(base) {
  const b = (base || baseUrl()).replace(/\/$/, '');
  return http.get(`${b}/api/health/ready`, { tags: { name: '/api/health/ready' } });
}
