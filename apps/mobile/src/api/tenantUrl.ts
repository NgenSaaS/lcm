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

/** Apex domain for `{tenant}.{root}` routing (REQ-1.1). */
export function getRootDomain(): string {
  return (
    process.env.EXPO_PUBLIC_ROOT_DOMAIN ||
    extra().rootDomain ||
    DEFAULT_ROOT
  )
    .trim()
    .replace(/^\.+/, '')
}

/**
 * Fixed override (dev / staging). When unset, base URL is built from tenant slug.
 */
export function getFixedApiBaseUrl(): string {
  return (
    process.env.EXPO_PUBLIC_API_BASE_URL ||
    extra().apiBaseUrl ||
    ''
  ).replace(/\/$/, '')
}

/** Path prefix — platform uses `/api`; SRS documents `/api/v1`. */
export function getApiPrefix(): string {
  const p = (process.env.EXPO_PUBLIC_API_PREFIX || extra().apiPrefix || '/api').trim()
  if (!p.startsWith('/')) return `/${p}`
  return p.replace(/\/$/, '') || '/api'
}

/** Build tenant origin: https://{tenant}.{rootDomain} */
export function buildTenantOrigin(tenantName: string): string {
  const slug = tenantName.trim().toLowerCase().replace(/[^a-z0-9-]/g, '')
  if (!slug) throw new Error('Tenant name is required')
  return `https://${slug}.${getRootDomain()}`
}

/**
 * Resolve network target for a tenant (REQ-1.1).
 * Prefer fixed base in development; otherwise dynamic tenant host.
 */
export function resolveTenantBaseUrl(tenantName: string): string {
  const fixed = getFixedApiBaseUrl()
  if (fixed) return fixed
  return buildTenantOrigin(tenantName)
}

export function tenantHint(tenantName: string): string {
  const slug = tenantName.trim().toLowerCase() || 'tenant'
  const fixed = getFixedApiBaseUrl()
  if (fixed) return `${fixed}${getApiPrefix()}`
  return `https://${slug}.${getRootDomain()}${getApiPrefix()}/v1`
}
