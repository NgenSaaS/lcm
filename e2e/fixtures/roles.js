// @ts-check
/**
 * Credential map for local demo users + env overrides (api/staging/demo).
 * Local JSON CRM uses admin@demo.com; API/demo seed uses demo_users.py master admin.
 * Alpha tenant (prod-local): admin@alpha.demo / Demo#Verify2026!, staff *@alpha.demo / demo.
 */
const mode = String(process.env.E2E_MODE || 'local').toLowerCase()
const reportSuiteModes = new Set([
  'portal',
  'clients',
  'enquiries',
  'quotations',
  'invoices',
  'shipments',
  'users',
  'email-templates',
  'customs',
  'reports',
  'dashboard',
  'help',
  'compliance',
  'accounting',
  'bulk-import',
  'ingest',
  'lead-capture',
  'security',
  'audit-logs',
  'settings',
  'platform',
])
const apiLike =
  mode === 'api' ||
  mode === 'demo' ||
  mode === 'staging' ||
  mode === 'focus' ||
  reportSuiteModes.has(mode)


function stripTrailingSlash(url) {
  return String(url || '')
    .trim()
    .replace(/\/$/, '')
}

/** Tenant workspace host for role chapters (e.g. https://alpha.exphosted.com:8443). */
export function tenantBaseUrl() {
  return (
    stripTrailingSlash(process.env.E2E_TENANT_BASE_URL) ||
    stripTrailingSlash(process.env.E2E_BASE_URL) ||
    ''
  )
}

/** Platform control-plane host (e.g. https://default.exphosted.com:8443). */
export function platformBaseUrl() {
  return (
    stripTrailingSlash(process.env.E2E_PLATFORM_BASE_URL) ||
    tenantBaseUrl() ||
    ''
  )
}

export function tenantSlug() {
  const fromEnv = String(process.env.E2E_TENANT_SLUG || '').trim()
  if (fromEnv) return fromEnv
  const host = tenantBaseUrl()
  if (host.includes('://alpha.')) return 'alpha'
  if (host.includes('://bravo.')) return 'bravo'
  if (host.includes('://charlie.')) return 'charlie'
  return 'default'
}

const slug = tenantSlug()
const namespaced = slug !== 'default'
const staffDomain = namespaced ? `${slug}.demo` : 'demo.com'
const alphaAdminPassword = process.env.DEMO_TENANT_ADMIN_PASSWORD || 'Demo#Verify2026!'

export const roles = {
  admin: {
    email:
      process.env.E2E_ADMIN_EMAIL ||
      (namespaced
        ? `admin@${staffDomain}`
        : apiLike
          ? 'reachpraburaj@gmail.com'
          : 'admin@demo.com'),
    password:
      process.env.E2E_ADMIN_PASSWORD ||
      (namespaced ? alphaAdminPassword : apiLike ? 'Lcm#Prabu2026!Secure9' : 'demo'),
  },
  boss: {
    email: process.env.E2E_BOSS_EMAIL || `boss@${staffDomain}`,
    password:
      process.env.E2E_BOSS_PASSWORD ||
      (namespaced ? 'demo' : process.env.E2E_ADMIN_PASSWORD || 'demo'),
  },
  sales: {
    email: process.env.E2E_SALES_EMAIL || `sales@${staffDomain}`,
    password:
      process.env.E2E_SALES_PASSWORD ||
      (namespaced ? 'demo' : process.env.E2E_ADMIN_PASSWORD || 'demo'),
  },
  pricing: {
    email: process.env.E2E_PRICING_EMAIL || `pricing@${staffDomain}`,
    password:
      process.env.E2E_PRICING_PASSWORD ||
      (namespaced ? 'demo' : process.env.E2E_ADMIN_PASSWORD || 'demo'),
  },
  /** Second pricing analyst (demo seed: pricing2@…). Required for multi-assignee journeys. */
  pricing2: {
    email: process.env.E2E_PRICING2_EMAIL || `pricing2@${staffDomain}`,
    password:
      process.env.E2E_PRICING2_PASSWORD ||
      (namespaced ? 'demo' : process.env.E2E_ADMIN_PASSWORD || 'demo'),
  },
  platform: {
    email: process.env.E2E_PLATFORM_EMAIL || '',
    password: process.env.E2E_PLATFORM_PASSWORD || '',
  },
  portal: {
    email:
      process.env.E2E_PORTAL_EMAIL ||
      (namespaced ? `portal@${staffDomain}` : ''),
    password:
      process.env.E2E_PORTAL_PASSWORD ||
      (namespaced ? 'Demo#Portal2026!' : ''),
  },
}

/** Platform control-plane login (env or default-tenant master admin). */
export function platformCredentials() {
  return {
    email: roles.platform.email || process.env.E2E_ADMIN_EMAIL || 'reachpraburaj@gmail.com',
    password:
      roles.platform.password ||
      process.env.E2E_PLATFORM_PASSWORD ||
      'Lcm#Prabu2026!Secure9',
  }
}

export function allowDestructive() {
  return String(process.env.E2E_ALLOW_DESTRUCTIVE || '').trim() === '1'
}

export function isDemoMode() {
  return String(process.env.E2E_MODE || '').toLowerCase() === 'demo'
}

/**
 * Fail fast in demo mode when a persona cannot log in.
 * @param {'admin'|'boss'|'sales'|'pricing'|'platform'|'portal'} role
 */
export function requireDemoRole(role) {
  if (role === 'portal') {
    if (!roles.portal.email || !roles.portal.password) {
      throw new Error(
        'Demo portal chapter requires E2E_PORTAL_EMAIL and E2E_PORTAL_PASSWORD.',
      )
    }
    return { email: roles.portal.email, password: roles.portal.password }
  }
  if (role === 'platform') {
    const creds = platformCredentials()
    if (!creds.email || !creds.password) {
      throw new Error(
        'Demo platform chapter requires E2E_PLATFORM_* or E2E_ADMIN_* credentials.',
      )
    }
    return creds
  }
  const fromRole = roles[role]
  if (!fromRole?.email || !fromRole?.password) {
    throw new Error(`Demo role "${role}" is missing email/password.`)
  }
  return { email: fromRole.email, password: fromRole.password }
}
