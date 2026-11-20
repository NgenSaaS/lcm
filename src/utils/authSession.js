/** True when a real session user is present (id or email). Token alone is not
 * enough, and incomplete objects (SPA HTML misread as `/me`) must not count. */
export function selectIsAuthenticated(state) {
  const user = state?.auth?.user
  if (!user || typeof user !== 'object') return false
  return Boolean(user.id || user.email)
}

/** Reject axios HTML/string bodies and partial `/me` payloads. */
export function isCompleteAuthUser(user) {
  return Boolean(user && typeof user === 'object' && (user.id || user.email))
}

/** SaaS tenant id from `/me` (null for platform operators). */
export function selectTenantId(state) {
  return state?.auth?.user?.tenantId ?? null
}

/** SaaS tenant slug from `/me`. */
export function selectTenantSlug(state) {
  return state?.auth?.user?.tenantSlug ?? null
}

/**
 * A platform operator signed in without a workspace (typically on the apex domain).
 * The CRM's tenant data is out of reach for them, so staff pages send them to /platform.
 */
export function isWorkspacelessPlatformAdmin(user) {
  return Boolean(user && user.isPlatformAdmin && !user.tenantId)
}

/** LCM platform operator flag from `/me`. */
export function selectIsPlatformAdmin(state) {
  return Boolean(state?.auth?.user?.isPlatformAdmin)
}

/** First-tenant master operator — only this user may grant platform admin. */
export function selectIsPrimaryPlatformAdmin(state) {
  const user = state?.auth?.user
  if (!user?.isPlatformAdmin) return false
  // Server decides (PLATFORM_PRIMARY_ADMIN_ID); `u_admin` is the legacy id.
  return user.isPrimaryPlatformAdmin ?? user.id === 'u_admin'
}

const EMPTY_MODULES = Object.freeze([])

/** Enabled CRM module codes from `/me` (`enabledModules`). */
export function selectEnabledModules(state) {
  const list = state?.auth?.user?.enabledModules
  return Array.isArray(list) ? list : EMPTY_MODULES
}
