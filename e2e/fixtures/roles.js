// @ts-check

/**
 * Credential map for local demo users + env overrides (api/staging).
 */
export const roles = {
  admin: {
    email: process.env.E2E_ADMIN_EMAIL || 'admin@demo.com',
    password: process.env.E2E_ADMIN_PASSWORD || 'demo',
  },
  boss: {
    email: process.env.E2E_BOSS_EMAIL || 'boss@demo.com',
    password: process.env.E2E_BOSS_PASSWORD || process.env.E2E_ADMIN_PASSWORD || 'demo',
  },
  sales: {
    email: process.env.E2E_SALES_EMAIL || 'sales@demo.com',
    password: process.env.E2E_SALES_PASSWORD || process.env.E2E_ADMIN_PASSWORD || 'demo',
  },
  pricing: {
    email: process.env.E2E_PRICING_EMAIL || 'pricing@demo.com',
    password: process.env.E2E_PRICING_PASSWORD || process.env.E2E_ADMIN_PASSWORD || 'demo',
  },
  platform: {
    email: process.env.E2E_PLATFORM_EMAIL || '',
    password: process.env.E2E_PLATFORM_PASSWORD || '',
  },
  portal: {
    email: process.env.E2E_PORTAL_EMAIL || '',
    password: process.env.E2E_PORTAL_PASSWORD || '',
  },
}

export function tenantSlug() {
  return String(process.env.E2E_TENANT_SLUG || 'default').trim() || 'default'
}

export function allowDestructive() {
  return String(process.env.E2E_ALLOW_DESTRUCTIVE || '').trim() === '1'
}
