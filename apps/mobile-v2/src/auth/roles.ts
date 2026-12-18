/** Field app roles — sales, pricing, client portal. Boss/admin stay on desktop. */

export type AppRole = 'sales' | 'pricing' | 'client_portal' | string

export const FIELD_ROLES = new Set(['sales', 'pricing', 'client_portal'])

export function normalizeRole(role: unknown): AppRole {
  const r = String(role || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
  if (r === 'client' || r === 'shipper') return 'client_portal'
  return r
}

export function isFieldRole(role: AppRole) {
  return FIELD_ROLES.has(normalizeRole(role))
}

export function homeHref(role: AppRole): '/(tabs)/home' | '/(tabs)/inbox' | '/(tabs)/quotes' {
  const r = normalizeRole(role)
  if (r === 'pricing') return '/(tabs)/inbox'
  if (r === 'client_portal') return '/(tabs)/quotes'
  return '/(tabs)/home'
}

export function tabInitialRoute(role: AppRole): 'home' | 'inbox' | 'quotes' {
  const r = normalizeRole(role)
  if (r === 'pricing') return 'inbox'
  if (r === 'client_portal') return 'quotes'
  return 'home'
}

export function moduleTitle(role: AppRole): string {
  switch (normalizeRole(role)) {
    case 'sales':
      return 'Sales'
    case 'pricing':
      return 'Pricing'
    case 'client_portal':
      return 'Client Portal'
    default:
      return 'nGenSaaS Field'
  }
}
