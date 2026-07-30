import axios, { AxiosInstance } from 'axios'
import Constants from 'expo-constants'
import { getAccessToken, getRefreshToken, saveTokens, clearTokens } from '../auth/secureTokens'

const extraBase =
  process.env.EXPO_PUBLIC_API_BASE_URL ||
  (Constants.expoConfig?.extra as { apiBaseUrl?: string } | undefined)?.apiBaseUrl ||
  ''

export function getApiBaseUrl() {
  return (extraBase || '').replace(/\/$/, '')
}

let client: AxiosInstance | null = null
let refreshPromise: Promise<string | null> | null = null

async function refreshAccessToken(): Promise<string | null> {
  const refresh = await getRefreshToken()
  if (!refresh) return null
  const base = getApiBaseUrl()
  try {
    const { data } = await axios.post(
      `${base}/api/auth/refresh`,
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
  const baseURL = getApiBaseUrl()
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
      const original = error.config as (typeof error.config & { _retry?: boolean }) | undefined
      if (error.response?.status === 401 && original && !original._retry) {
        original._retry = true
        refreshPromise = refreshPromise || refreshAccessToken().finally(() => {
          refreshPromise = null
        })
        const access = await refreshPromise
        if (access) {
          original.headers = original.headers || {}
          original.headers.Authorization = `Bearer ${access}`
          return client!.request(original)
        }
      }
      return Promise.reject(error)
    },
  )

  return client
}
