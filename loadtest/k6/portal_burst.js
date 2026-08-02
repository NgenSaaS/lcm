/**
 * Portal-only burst across TENANTS (KPI + list mix).
 * Env: TENANTS, ROOT_DOMAIN, WEB_HTTPS_PORT, PORTAL_VUS_PER_TENANT, PORTAL_DURATION
 */
import { sleep } from 'k6';
import { Trend } from 'k6/metrics';
import {
  env,
  tenantSlugs,
  tenantBaseUrl,
  loginAs,
  runPortalIteration,
  healthReady,
} from './lib.js';

const portalTrend = new Trend('portal_burst_duration', true);
const slugs = tenantSlugs();
const vusPer = parseInt(env('PORTAL_VUS_PER_TENANT', '10'), 10) || 10;
const duration = env('PORTAL_DURATION', '5m');

function buildScenarios() {
  const scenarios = {};
  for (const slug of slugs) {
    scenarios[`portal_${slug}`] = {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: Math.max(2, Math.floor(vusPer / 2)) },
        { duration: '1m', target: vusPer },
        { duration: duration, target: vusPer },
        { duration: '30s', target: 0 },
      ],
      exec: 'portalVu',
      env: { VU_TENANT: slug },
      tags: { tenant: slug, persona: 'portal' },
    };
  }
  return scenarios;
}

export const options = {
  scenarios: buildScenarios(),
  thresholds: {
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<2000'],
    checks: ['rate>0.93'],
  },
  insecureSkipTLSVerify: true,
};

export function setup() {
  const ready = healthReady(tenantBaseUrl(slugs[0]));
  if (ready.status !== 200) {
    console.warn(`health/ready status=${ready.status}`);
  }
  const sessions = {};
  for (const slug of slugs) {
    const base = tenantBaseUrl(slug);
    sessions[slug] = loginAs({ slug, base, persona: 'portal' });
  }
  return sessions;
}

export function portalVu(data) {
  const slug = __ENV.VU_TENANT || slugs[__VU % slugs.length];
  const session = data[slug];
  if (!session || !session.ok) {
    sleep(1);
    return;
  }
  const t0 = Date.now();
  runPortalIteration(session);
  portalTrend.add(Date.now() - t0);
  sleep(0.25 + Math.random() * 0.35);
}

export default function () {
  sleep(1);
}
