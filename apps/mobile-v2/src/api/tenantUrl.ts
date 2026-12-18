import Constants from 'expo-constants'

const DEFAULT_ROOT = 'ngensaas.shop'

type Extra = {
  rootDomain?: string
  apiBaseUrl?: string
  apiPrefix?: string
}

function extra(): Extra {
  return (Constants.expoConfig?.extra as Extra | undefined) || {}
}

export function getRootDomain(): string {
  return (
    process.env.EXPO_PUBLIC_ROOT_DOMAIN ||
    extra().rootDomain ||
    DEFAULT_ROOT
  )
    .trim()
    .replace(/^\.+/, '')
}

export function getFixedApiBaseUrl(): string {
  return (
    process.env.EXPO_PUBLIC_API_BASE_URL ||
    extra().apiBaseUrl ||
    ''
  ).replace(/\/$/, '')
}

export function getApiPrefix(): string {
  const p = (process.env.EXPO_PUBLIC_API_PREFIX || extra().apiPrefix || '/api').trim()
  if (!p.startsWith('/')) return `/${p}`
  return p.replace(/\/$/, '') || '/api'
}

export function buildTenantOrigin(tenantName: string): string {
  const slug = tenantName.trim().toLowerCase().replace(/[^a-z0-9-]/g, '')
  if (!slug) throw new Error('Tenant name is required')
  return `https://${slug}.${getRootDomain()}`
}

export function resolveTenantBaseUrl(tenantName: string): string {
  const fixed = getFixedApiBaseUrl()
  if (fixed) return fixed
  return buildTenantOrigin(tenantName)
}

export function tenantHint(tenantName: string): string {
  const slug = tenantName.trim().toLowerCase() || 'tenant'
  const fixed = getFixedApiBaseUrl()
  if (fixed) return `${fixed}${getApiPrefix()}`
  return `https://${slug}.${getRootDomain()}${getApiPrefix()}`
}
