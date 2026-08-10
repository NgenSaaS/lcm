const STORAGE_KEY = 'logistics-crm-api-base-url'

function normalizeBaseUrl(url) {
  return String(url ?? '')
    .trim()
    .replace(/\/+$/, '')
}

/**
 * Same-origin CRM expects empty base. Absolute http(s) is for cross-origin APIs.
 * Reject corrupt bake-ins like `,VITE_ROOT_DOMAIN=…` from CSV build-args.
 */
function isUsableApiBaseUrl(url) {
  if (!url) return true
  if (/^https?:\/\//i.test(url)) {
    try {
      // eslint-disable-next-line no-new
      new URL(url)
      return true
    } catch {
      return false
    }
  }
  return false
}

/** Absolute http(s) URL whose origin differs from the page (different host or port). */
function isCrossOriginAbsolute(url) {
  if (!url || !/^https?:\/\//i.test(url)) return false
  if (typeof window === 'undefined') return false
  try {
    return new URL(url).origin !== window.location.origin
  } catch {
    return true
  }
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
 * In Vite DEV, drop absolute cross-origin bases (e.g. `http://127.0.0.1:8000` while
 * the UI is on `http://localhost:5173`). SameSite=Lax cookies are not sent on that
 * XHR, so `/auth/me` and `/api/app/shell` return 401 after reload (JWT is never
 * persisted). Prefer an empty base so `/api` uses the Vite proxy (same-origin).
 *
 * This applies to both `VITE_API_BASE_URL` and the Settings localStorage override —
 * previously only the override was filtered, so a populated `.env` still broke cookie auth.
 */
export function getEffectiveApiBaseUrl() {
  const buildTimeRaw = normalizeBaseUrl(import.meta.env.VITE_API_BASE_URL)
  const runtimeRaw = getRuntimeApiBaseUrl()
  const buildTime = isUsableApiBaseUrl(buildTimeRaw) ? buildTimeRaw : ''
  const runtime = isUsableApiBaseUrl(runtimeRaw) ? runtimeRaw : ''
  if (runtimeRaw && !runtime) {
    setRuntimeApiBaseUrl('')
  }
  const candidate = buildTime || runtime

  // #region agent log
  if (typeof fetch !== 'undefined' && (buildTimeRaw || runtimeRaw || candidate)) {
    fetch('http://127.0.0.1:7338/ingest/df649b97-c6d1-43b9-a602-67d41f9c9d7a', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Debug-Session-Id': '5c26bc' },
      body: JSON.stringify({
        sessionId: '5c26bc',
        runId: 'pre-fix',
        hypothesisId: 'C',
        location: 'apiEndpointConfig.js:getEffectiveApiBaseUrl',
        message: 'resolved api base',
        data: {
          buildTimeRaw: buildTimeRaw || null,
          buildTimeUsable: isUsableApiBaseUrl(buildTimeRaw),
          runtimeRaw: runtimeRaw || null,
          candidate: candidate || '(same-origin)',
        },
        timestamp: Date.now(),
      }),
    }).catch(() => {})
  }
  // #endregion

  if (import.meta.env.DEV && isCrossOriginAbsolute(candidate)) {
    if (runtime && isCrossOriginAbsolute(runtime)) {
      setRuntimeApiBaseUrl('')
    }
    return ''
  }

  return candidate
}

export { STORAGE_KEY as API_BASE_URL_STORAGE_KEY }
