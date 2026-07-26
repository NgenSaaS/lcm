const STORAGE_KEY = 'logistics-crm-api-base-url'

function normalizeBaseUrl(url) {
  return String(url ?? '')
    .trim()
    .replace(/\/+$/, '')
}

/** Runtime override set from Settings (survives reload; not baked into the web image). */
export function getRuntimeApiBaseUrl() {
  if (typeof localStorage === 'undefined') return ''
  try {
    return normalizeBaseUrl(localStorage.getItem(STORAGE_KEY))
  } catch {
    return ''
  }
}

/** @param {string} url Empty string clears the override. */
export function setRuntimeApiBaseUrl(url) {
  if (typeof localStorage === 'undefined') return
  const v = normalizeBaseUrl(url)
  try {
    if (v) localStorage.setItem(STORAGE_KEY, v)
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* quota / private mode */
  }
}

/**
 * Build-time env first when set; otherwise runtime override from Settings.
 *
 * In Vite DEV, drop absolute cross-origin overrides (e.g. http://127.0.0.1:8000 while
 * the UI is on http://localhost:5173). SameSite=Lax cookies are not sent on that XHR,
 * so every /auth/me after login returns 401. Prefer the empty base URL so `/api` uses
 * the Vite proxy (same-origin).
 */
export function getEffectiveApiBaseUrl() {
  const buildTime = normalizeBaseUrl(import.meta.env.VITE_API_BASE_URL)
  if (buildTime) return buildTime

  const runtime = getRuntimeApiBaseUrl()
  if (
    import.meta.env.DEV &&
    typeof window !== 'undefined' &&
    runtime &&
    /^https?:\/\//i.test(runtime)
  ) {
    try {
      if (new URL(runtime).origin !== window.location.origin) {
        setRuntimeApiBaseUrl('')
        return ''
      }
    } catch {
      setRuntimeApiBaseUrl('')
      return ''
    }
  }
  return runtime
}

export { STORAGE_KEY as API_BASE_URL_STORAGE_KEY }
