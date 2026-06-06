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
let onAuthUnauthorized = () => {}

/** Call once from `main.jsx` to avoid circular imports with the store. */
export function bindApiAuth({ getToken, onUnauthorized }) {
  getAuthToken = getToken
  onAuthUnauthorized = onUnauthorized
}

apiClient.interceptors.request.use((config) => {
  const token = getAuthToken()
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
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
    if (err.response?.status === 401 && getAuthToken()) {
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
