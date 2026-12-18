/**
 * Impersonation tab state. A super admin's "Impersonate" opens a new tab at `/impersonate#code=…`;
 * that tab swaps the one-time code for a short-lived token kept in *this tab's* sessionStorage and
 * sends it as a Bearer header. The tab's app state is persisted to sessionStorage too, so the super
 * admin's own tabs (cookie session + localStorage) are never touched.
 */
export const IMPERSONATION_KEY = 'lcm_impersonation'
export const IMPERSONATION_PATH = '/impersonate'

function session() {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null
  } catch {
    return null
  }
}

/** @returns {{ token: string, expiresAt?: string, user?: object, impersonationId?: string } | null} */
export function getImpersonation() {
  const s = session()
  if (!s) return null
  try {
    const raw = s.getItem(IMPERSONATION_KEY)
    const v = raw ? JSON.parse(raw) : null
    return v && typeof v.token === 'string' && v.token ? v : null
  } catch {
    return null
  }
}

export function setImpersonation(value) {
  session()?.setItem(IMPERSONATION_KEY, JSON.stringify(value))
}

export function clearImpersonation() {
  session()?.removeItem(IMPERSONATION_KEY)
}

/** True in a tab opened for impersonation (decided once per page load). */
export function isImpersonationTab() {
  if (getImpersonation()) return true
  try {
    return typeof window !== 'undefined' && window.location.pathname === IMPERSONATION_PATH
  } catch {
    return false
  }
}

export function impersonationToken() {
  return getImpersonation()?.token || null
}

/** Leave the impersonated session in this tab and show the "ended" screen. */
export function showImpersonationEnded(reason = 'ended') {
  clearImpersonation()
  if (typeof window !== 'undefined') {
    window.location.replace(`${IMPERSONATION_PATH}?ended=${encodeURIComponent(reason)}`)
  }
}
