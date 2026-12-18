import axios from 'axios'
import {
  shouldTrackAxiosRequest,
  trackRequestEnd,
  trackRequestStart,
} from './requestLoading'
import { getEffectiveApiBaseUrl } from './apiEndpointConfig'

export const apiClient = axios.create({
  baseURL: getEffectiveApiBaseUrl(),
  headers: { 'Content-Type': 'application/json' },
  withCredentials: true,
})

let getAuthToken = () => null
let onAuthUnauthorized = () => {}
/** Prevents 401 → logout → /auth/logout 401 → logout storms that stick the global loader. */
let handlingUnauthorized = false

/** Call once from `main.jsx` to avoid circular imports with the store. */
export function bindApiAuth({ getToken, onUnauthorized }) {
  getAuthToken = getToken
  onAuthUnauthorized = onUnauthorized
}

function readCsrfCookie() {
  if (typeof document === 'undefined') return ''
  const match = document.cookie.match(/(?:^|; )lcm_csrf=([^;]*)/)
  return match ? decodeURIComponent(match[1]) : ''
}

export const DEV_TENANT_SLUG_KEY = 'lcm_dev_tenant_slug'

/**
 * Tenant slug for local development. In production the tenant is resolved from the
 * request Host (subdomain), so no header is sent. In dev (Vite) there is no
 * subdomain, so we forward `X-Tenant-Slug` from `VITE_DEV_TENANT_SLUG` or the
 * `lcm_dev_tenant_slug` localStorage override (default `default`).
 */
export function getDevTenantSlug() {
  const env = String(import.meta.env.VITE_DEV_TENANT_SLUG ?? '').trim()
  if (env) return env
  try {
    if (typeof localStorage !== 'undefined') {
      const ls = localStorage.getItem(DEV_TENANT_SLUG_KEY)
      if (ls && ls.trim()) return ls.trim()
    }
  } catch {
    /* private mode / storage disabled */
  }
  return 'default'
}

/** Auth endpoints that 401 without a session — must not re-enter logout. */
function isAuthSessionEndpoint(url) {
  return (
    url.includes('/api/auth/login') ||
    url.includes('/api/auth/logout') ||
    url.includes('/api/auth/refresh') ||
    // ProtectedRoute restore handles 401; logging out here races the gate.
    url.includes('/api/auth/me')
  )
}

apiClient.interceptors.request.use((config) => {
  // Resolve on every request so clearing a stale Settings override takes effect without a hard reload.
  config.baseURL = getEffectiveApiBaseUrl()
  // Prefer cookie session; still send Bearer when memory token exists (tests / transitional).
  const token = getAuthToken()
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  const method = String(config.method || 'get').toUpperCase()
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const csrf = readCsrfCookie()
    if (csrf) {
      config.headers['X-CSRF-Token'] = csrf
    }
  }
  // Dev tenant resolution (no subdomain locally). Never overwrite an explicit header.
  if (import.meta.env.DEV && !config.headers['X-Tenant-Slug']) {
    const slug = getDevTenantSlug()
    if (slug) config.headers['X-Tenant-Slug'] = slug
  }
  if (shouldTrackAxiosRequest(config)) {
    config.__trackedLoader = true
    trackRequestStart()
  }
  return config
})

apiClient.interceptors.response.use(
  (r) => {
    if (r.config?.__trackedLoader) trackRequestEnd()
    return r
  },
  (err) => {
    if (err.config?.__trackedLoader) trackRequestEnd()
    const status = err.response?.status
    const url = String(err.config?.url || '')
    if (status === 401 && !isAuthSessionEndpoint(url) && !handlingUnauthorized) {
      handlingUnauthorized = true
      try {
        onAuthUnauthorized()
      } finally {
        // Hold the gate briefly so parallel 401s (shell + clients + onboarding)
        // cannot re-enter logout and so a racing /auth/me cannot win mid-clear.
        const release = () => {
          handlingUnauthorized = false
        }
        if (typeof window !== 'undefined') window.setTimeout(release, 400)
        else queueMicrotask(release)
      }
    }
    return Promise.reject(err)
  },
)

export function getApiBaseUrl() {
  return getEffectiveApiBaseUrl()
}

export function getBuildTimeApiBaseUrl() {
  return String(import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '')
}
