/**
 * Multi-tenant concurrent load: staff + portal VUs across TENANTS in parallel.
 *
 * Env:
 *   TENANTS=alpha,bravo,charlie
 *   ROOT_DOMAIN=exphosted.com  WEB_HTTPS_PORT=8443
 *   MULTI_PROFILE=smoke|average|peak|spike|soak|default
 *   STAFF_VUS_PER_TENANT / PORTAL_VUS_PER_TENANT (override profile defaults)
 *   SOAK_DURATION=30m (soak profile)
 *   CREATE_ENQUIRY=1
 */
import { sleep } from 'k6';
import { Trend } from 'k6/metrics';
import {
  env,
  tenantSlugs,
  tenantBaseUrl,
  setupMultiTenantSessions,
  runStaffIteration,
  runPortalIteration,
  healthReady,
} from './lib.js';

const staffListTrend = new Trend('staff_list_duration', true);
const portalListTrend = new Trend('portal_list_duration', true);

const profile = env('MULTI_PROFILE', 'default');
const slugs = tenantSlugs();

function num(name, fallback) {
  const v = parseInt(env(name, String(fallback)), 10);
  return Number.isFinite(v) ? v : fallback;
}

/** Profile → stages / VUs / thresholds */
function profileConfig() {
  const staffPer = num('STAFF_VUS_PER_TENANT', 0);
  const portalPer = num('PORTAL_VUS_PER_TENANT', 0);

  if (profile === 'smoke') {
    return {
      staffVus: staffPer || 2,
      portalVus: portalPer || 2,
      stages: null,
      duration: '2m',
      thresholds: {
        http_req_failed: ['rate<0.01'],
        http_req_duration: ['p(95)<800'],
        checks: ['rate>0.95'],
      },
    };
  }
  if (profile === 'average') {
    return {
      staffVus: staffPer || 8,
      portalVus: portalPer || 5,
      stages: [
        { duration: '1m', target: 0 }, // filled per scenario
      ],
      ramp: true,
      staffTarget: staffPer || 8,
      portalTarget: portalPer || 5,
      stagesStaff: [
        { duration: '2m', target: staffPer || 8 },
        { duration: '8m', target: staffPer || 8 },
        { duration: '1m', target: 0 },
      ],
      stagesPortal: [
        { duration: '2m', target: portalPer || 5 },
        { duration: '8m', target: portalPer || 5 },
        { duration: '1m', target: 0 },
      ],
      thresholds: {
        http_req_failed: ['rate<0.01'],
        http_req_duration: ['p(95)<1200'],
        checks: ['rate>0.95'],
      },
    };
  }
  if (profile === 'peak') {
    return {
      staffVus: staffPer || 15,
      portalVus: portalPer || 10,
      ramp: true,
      stagesStaff: [
        { duration: '2m', target: staffPer || 15 },
        { duration: '3m', target: (staffPer || 15) * 2 },
        { duration: '8m', target: (staffPer || 15) * 2 },
        { duration: '2m', target: 0 },
      ],
      stagesPortal: [
        { duration: '2m', target: portalPer || 10 },
        { duration: '3m', target: (portalPer || 10) * 2 },
        { duration: '8m', target: (portalPer || 10) * 2 },
        { duration: '2m', target: 0 },
      ],
      thresholds: {
        http_req_failed: ['rate<0.02'],
        http_req_duration: ['p(95)<2000'],
        checks: ['rate>0.93'],
      },
    };
  }
  if (profile === 'spike') {
    return {
      staffVus: staffPer || 20,
      portalVus: portalPer || 15,
      ramp: true,
      stagesStaff: [
        { duration: '30s', target: 5 },
        { duration: '30s', target: staffPer || 20 },
        { duration: '1m', target: staffPer || 20 },
        { duration: '30s', target: 5 },
        { duration: '30s', target: 0 },
      ],
      stagesPortal: [
        { duration: '30s', target: 3 },
        { duration: '30s', target: portalPer || 15 },
        { duration: '1m', target: portalPer || 15 },
        { duration: '30s', target: 3 },
        { duration: '30s', target: 0 },
      ],
      thresholds: {
        http_req_failed: ['rate<0.05'],
        http_req_duration: ['p(95)<3000'],
        checks: ['rate>0.85'],
      },
    };
  }
  if (profile === 'soak') {
    const dur = env('SOAK_DURATION', '30m');
    return {
      staffVus: staffPer || 10,
      portalVus: portalPer || 7,
      duration: dur,
      thresholds: {
        http_req_failed: ['rate<0.01'],
        http_req_duration: ['p(95)<1500'],
        checks: ['rate>0.95'],
      },
    };
  }
  // default — concurrent steady (plan defaults ~15 staff / 10 portal per tenant)
  return {
    staffVus: staffPer || 15,
    portalVus: portalPer || 10,
    ramp: true,
    stagesStaff: [
      { duration: '1m', target: staffPer || 15 },
      { duration: '8m', target: staffPer || 15 },
      { duration: '1m', target: 0 },
    ],
    stagesPortal: [
      { duration: '1m', target: portalPer || 10 },
      { duration: '8m', target: portalPer || 10 },
      { duration: '1m', target: 0 },
    ],
    thresholds: {
      http_req_failed: ['rate<0.02'],
      http_req_duration: ['p(95)<2000'],
      checks: ['rate>0.93'],
    },
  };
}

const cfg = profileConfig();

/** Build k6 scenarios: staff_{slug} + portal_{slug} */
function buildScenarios() {
  const scenarios = {};
  for (const slug of slugs) {
    const staffName = `staff_${slug}`;
    const portalName = `portal_${slug}`;
    if (cfg.ramp && cfg.stagesStaff) {
      scenarios[staffName] = {
        executor: 'ramping-vus',
        startVUs: 0,
        stages: cfg.stagesStaff,
        exec: 'staffVu',
        env: { VU_TENANT: slug },
        tags: { tenant: slug, persona: 'staff' },
      };
      scenarios[portalName] = {
        executor: 'ramping-vus',
        startVUs: 0,
        stages: cfg.stagesPortal,
        exec: 'portalVu',
        env: { VU_TENANT: slug },
        tags: { tenant: slug, persona: 'portal' },
      };
    } else {
      scenarios[staffName] = {
        executor: 'constant-vus',
        vus: cfg.staffVus,
        duration: cfg.duration || '5m',
        exec: 'staffVu',
        env: { VU_TENANT: slug },
        tags: { tenant: slug, persona: 'staff' },
      };
      scenarios[portalName] = {
        executor: 'constant-vus',
        vus: cfg.portalVus,
        duration: cfg.duration || '5m',
        exec: 'portalVu',
        env: { VU_TENANT: slug },
        tags: { tenant: slug, persona: 'portal' },
      };
    }
  }
  return scenarios;
}

export const options = {
  scenarios: buildScenarios(),
  thresholds: cfg.thresholds,
  insecureSkipTLSVerify: true,
};

export function setup() {
  const first = tenantBaseUrl(slugs[0]);
  const ready = healthReady(first);
  if (ready.status !== 200) {
    console.warn(`health/ready status=${ready.status} — continuing; capacity may be skewed`);
  }
  return setupMultiTenantSessions(env('STAFF_PERSONA', 'sales'));
}

export function staffVu(data) {
  const slug = __ENV.VU_TENANT || slugs[__VU % slugs.length];
  const bundle = data[slug];
  if (!bundle || !bundle.staff || !bundle.staff.ok) {
    sleep(1);
    return;
  }
  const t0 = Date.now();
  runStaffIteration(bundle.staff);
  staffListTrend.add(Date.now() - t0);
  sleep(0.3 + Math.random() * 0.4);
}

export function portalVu(data) {
  const slug = __ENV.VU_TENANT || slugs[__VU % slugs.length];
  const bundle = data[slug];
  if (!bundle || !bundle.portal || !bundle.portal.ok) {
    sleep(1);
    return;
  }
  const t0 = Date.now();
  runPortalIteration(bundle.portal);
  portalListTrend.add(Date.now() - t0);
  sleep(0.3 + Math.random() * 0.5);
}

// Default export unused when scenarios define exec — keep for k6 compatibility
export default function () {
  sleep(1);
}
