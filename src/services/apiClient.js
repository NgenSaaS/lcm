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
})

let getAuthToken = () => null
let getRefreshToken = () => null
let onAuthUnauthorized = () => {}
let onTokensRefreshed = (_access, _refresh) => {}

/** Call once from `main.jsx` to avoid circular imports with the store. */
export function bindApiAuth({ getToken, getRefresh, onUnauthorized, onRefreshed }) {
  getAuthToken = getToken
  if (getRefresh) getRefreshToken = getRefresh
  onAuthUnauthorized = onUnauthorized
  if (onRefreshed) onTokensRefreshed = onRefreshed
}

apiClient.interceptors.request.use((config) => {
  if (!config.__skipAuth) {
    const token = getAuthToken()
    if (token) {
      config.headers.Authorization = `Bearer ${token}`
    }
  }
  if (shouldTrackAxiosRequest(config)) {
    config.__trackedLoader = true
    trackRequestStart()
  }
  return config
})

let refreshInFlight = null

apiClient.interceptors.response.use(
  (r) => {
    if (r.config?.__trackedLoader) trackRequestEnd()
    return r
  },
  async (err) => {
    if (err.config?.__trackedLoader) trackRequestEnd()
    const original = err.config
    const status = err.response?.status
    if (
      status === 401 &&
      original &&
      !original.__retry &&
      !original.__skipAuth &&
      getAuthToken()
    ) {
      const refresh = getRefreshToken()
      if (refresh) {
        try {
          if (!refreshInFlight) {
            refreshInFlight = axios.post(
              `${getEffectiveApiBaseUrl()}/api/auth/refresh`,
              { refreshToken: refresh },
              { headers: { 'Content-Type': 'application/json' } },
            )
          }
          const { data } = await refreshInFlight
          refreshInFlight = null
          const access = data.accessToken ?? data.access_token
          const nextRefresh = data.refreshToken ?? data.refresh_token ?? refresh
          onTokensRefreshed(access, nextRefresh)
          original.__retry = true
          original.headers = original.headers || {}
          original.headers.Authorization = `Bearer ${access}`
          return apiClient(original)
        } catch (refreshErr) {
          refreshInFlight = null
          onAuthUnauthorized()
          return Promise.reject(refreshErr)
        }
      }
      onAuthUnauthorized()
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
