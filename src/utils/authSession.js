/** True when a session user is present (cookie auth) or legacy in-memory JWT (local mode). */
export function selectIsAuthenticated(state) {
  return Boolean(state?.auth?.user || state?.auth?.token)
}

/** SaaS tenant id from `/me` (null for platform operators). */
export function selectTenantId(state) {
  return state?.auth?.user?.tenantId ?? null
}

/** SaaS tenant slug from `/me`. */
export function selectTenantSlug(state) {
  return state?.auth?.user?.tenantSlug ?? null
}

/** LCM platform operator flag from `/me`. */
export function selectIsPlatformAdmin(state) {
  return Boolean(state?.auth?.user?.isPlatformAdmin)
}

/** First-tenant master operator — only this user may grant platform admin. */
export function selectIsPrimaryPlatformAdmin(state) {
  const user = state?.auth?.user
  return Boolean(user?.isPlatformAdmin && user?.id === 'u_admin')
}

/** Enabled CRM module codes from `/me` (`enabledModules`). */
export function selectEnabledModules(state) {
  const list = state?.auth?.user?.enabledModules
  return Array.isArray(list) ? list : []
}
