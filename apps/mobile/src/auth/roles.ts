/** Role helpers for module gating. */
export type AppRole = 'sales' | 'pricing' | 'boss' | 'client_portal' | 'admin' | string

export const STAFF_ROLES = new Set(['admin', 'sales', 'pricing', 'boss'])

export function normalizeRole(role: unknown): AppRole {
  const r = String(role || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
  if (r === 'client' || r === 'shipper') return 'client_portal'
  return r
}

export function canAccessSales(role: AppRole) {
  return role === 'sales' || role === 'admin' || role === 'boss'
}

export function canAccessPricing(role: AppRole) {
  return role === 'pricing' || role === 'admin' || role === 'boss'
}

export function canAccessBoss(role: AppRole) {
  return role === 'boss' || role === 'admin'
}

export function canAccessClient(role: AppRole) {
  return role === 'client_portal'
}

export function primaryModule(role: AppRole): 'sales' | 'pricing' | 'client' | 'boss' {
  if (role === 'sales') return 'sales'
  if (role === 'pricing') return 'pricing'
  if (role === 'client_portal') return 'client'
  return 'boss'
}

export function moduleTitle(role: AppRole): string {
  switch (normalizeRole(role)) {
    case 'sales':
      return 'Sales'
    case 'pricing':
      return 'Pricing'
    case 'client_portal':
      return 'Client Portal'
    case 'boss':
      return 'Boss Console'
    case 'admin':
      return 'Operations'
    default:
      return 'nGenSaaS'
  }
}
