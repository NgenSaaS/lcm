import { getApiClient, getApiBaseUrl } from './client'
import axios from 'axios'

export type ResolvedWorkspace = {
  slug: string
  name: string
  status: string
  applicationName?: string
  applicationLogoUrl?: string | null
  faviconUrl?: string | null
}

export type LoginResult = {
  accessToken?: string
  refreshToken?: string | null
  mfaRequired?: boolean
  mfaToken?: string | null
  mustChangePassword?: boolean
}

export async function resolveWorkspace(slug: string): Promise<ResolvedWorkspace> {
  const base = getApiBaseUrl()
  const { data } = await axios.get(`${base}/api/public/tenants/resolve`, {
    params: { slug: slug.trim().toLowerCase() },
    timeout: 20000,
  })
  return data
}

export async function login(params: {
  email: string
  password: string
  tenantSlug: string
  mfaCode?: string
  mfaToken?: string
}): Promise<LoginResult> {
  const client = getApiClient()
  const { data } = await client.post('/api/auth/login', {
    email: params.email,
    password: params.password,
    tenantSlug: params.tenantSlug,
    mfaCode: params.mfaCode,
    mfaToken: params.mfaToken,
  })
  return {
    accessToken: data.access_token || data.accessToken,
    refreshToken: data.refresh_token || data.refreshToken || null,
    mfaRequired: Boolean(data.mfa_required ?? data.mfaRequired),
    mfaToken: data.mfa_token ?? data.mfaToken ?? null,
    mustChangePassword: Boolean(data.must_change_password ?? data.mustChangePassword),
  }
}

export async function fetchMe() {
  const { data } = await getApiClient().get('/api/auth/me', {
    // @ts-expect-error custom
    skipGlobalLoader: true,
  })
  return data
}

export async function fetchShell() {
  const { data } = await getApiClient().get('/api/app/shell')
  return data
}

export async function fetchAppearance() {
  const { data } = await getApiClient().get('/api/settings/appearance')
  return data
}

export async function logout() {
  try {
    await getApiClient().post('/api/auth/logout')
  } catch {
    /* ignore */
  }
}
