import axios, { AxiosInstance, AxiosRequestConfig } from 'axios'
import { getAccessToken, getRefreshToken, saveTokens, clearTokens } from '../auth/secureTokens'
import { getApiPrefix, getFixedApiBaseUrl } from './tenantUrl'

let client: AxiosInstance | null = null
let activeBaseUrl = ''
let refreshPromise: Promise<string | null> | null = null

export type ConflictError = {
  isConflict: true
  status: 409
  detail?: string
  serverRecord?: unknown
  clientPayload?: unknown
}

export function isConflictError(err: unknown): err is ConflictError {
  return Boolean(err && typeof err === 'object' && (err as ConflictError).isConflict)
}

export function getActiveBaseUrl() {
  return activeBaseUrl || getFixedApiBaseUrl()
}

export function configureApiBaseUrl(baseUrl: string) {
  const next = (baseUrl || '').replace(/\/$/, '')
  if (client && activeBaseUrl === next) return client
  activeBaseUrl = next
  client = null
  return getApiClient()
}

async function refreshAccessToken(): Promise<string | null> {
  const refresh = await getRefreshToken()
  if (!refresh) return null
  const base = getActiveBaseUrl()
  const prefix = getApiPrefix()
  try {
    const { data } = await axios.post(
      `${base}${prefix}/auth/refresh`,
      {},
      {
        headers: { Authorization: `Bearer ${refresh}` },
        timeout: 20000,
      },
    )
    const access = data?.access_token || data?.accessToken
    if (!access) return null
    const nextRefresh = data?.refresh_token || data?.refreshToken || refresh
    await saveTokens(access, nextRefresh)
    return access
  } catch {
    await clearTokens()
    return null
  }
}

export function getApiClient() {
  if (client) return client
  const baseURL = getActiveBaseUrl()
  client = axios.create({
    baseURL,
    timeout: 30000,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
  })

  client.interceptors.request.use(async (config) => {
    const token = await getAccessToken()
    if (token) {
      config.headers.Authorization = `Bearer ${token}`
    }
    return config
  })

  client.interceptors.response.use(
    (r) => r,
    async (error) => {
      const original = error.config as (AxiosRequestConfig & { _retry?: boolean }) | undefined
      if (error.response?.status === 409) {
        const conflict: ConflictError = {
          isConflict: true,
          status: 409,
          detail: error.response?.data?.detail,
          serverRecord: error.response?.data?.server || error.response?.data?.current,
          clientPayload: original?.data,
        }
        return Promise.reject(conflict)
      }
      if (error.response?.status === 401 && original && !original._retry) {
        original._retry = true
        refreshPromise =
          refreshPromise ||
          refreshAccessToken().finally(() => {
            refreshPromise = null
          })
        const access = await refreshPromise
        if (access) {
          original.headers = original.headers || {}
          ;(original.headers as Record<string, string>).Authorization = `Bearer ${access}`
          return client!.request(original)
        }
      }
      return Promise.reject(error)
    },
  )

  return client
}

export function apiPath(resourcePath: string): string {
  const prefix = getApiPrefix()
  const path = resourcePath.startsWith('/') ? resourcePath : `/${resourcePath}`
  if (path.startsWith(`${prefix}/`) || path === prefix) return path
  return `${prefix}${path}`
}

export function unwrapList(data: unknown): any[] {
  if (Array.isArray(data)) return data
  if (data && typeof data === 'object') {
    const d = data as Record<string, unknown>
    if (Array.isArray(d.items)) return d.items
    if (Array.isArray(d.data)) return d.data
    if (Array.isArray(d.results)) return d.results
  }
  return []
}

export function pickRecord(raw: unknown): Record<string, any> {
  if (!raw || typeof raw !== 'object') return {}
  const r = raw as Record<string, any>
  if (r.data && typeof r.data === 'object' && !Array.isArray(r.data)) {
    return { ...r, ...r.data }
  }
  return r
}
