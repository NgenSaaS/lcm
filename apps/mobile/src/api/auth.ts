import axios from 'axios'
import { configureApiBaseUrl, getApiClient, apiPath, getActiveBaseUrl } from './client'
import { resolveTenantBaseUrl } from './tenantUrl'
import { mapTenantBranding, TenantBranding } from '../theme/branding'

export type ResolvedWorkspace = {
  slug: string
  name: string
  status: string
  applicationName?: string
  applicationLogoUrl?: string | null
  faviconUrl?: string | null
  baseUrl: string
}

export type LoginResult = {
  accessToken?: string
  refreshToken?: string | null
  mfaRequired?: boolean
  mfaToken?: string | null
  mustChangePassword?: boolean
  /** REQ-1.3 theme payload when returned inline with login */
  tenantBranding?: TenantBranding | null
  raw?: unknown
}

export async function resolveWorkspace(tenantName: string): Promise<ResolvedWorkspace> {
  const slug = tenantName.trim().toLowerCase()
  const base = resolveTenantBaseUrl(slug)
  configureApiBaseUrl(base)
  try {
    const { data } = await axios.get(`${base}${apiPath('/public/tenants/resolve')}`, {
      params: { slug },
      timeout: 20000,
      headers: { 'X-Tenant-Slug': slug },
    })
    return {
      slug: data.slug || slug,
      name: data.name || slug,
      status: data.status || 'active',
      applicationName: data.applicationName || data.application_name,
      applicationLogoUrl: data.applicationLogoUrl ?? data.application_logo_url ?? null,
      faviconUrl: data.faviconUrl ?? data.favicon_url ?? null,
      baseUrl: base,
    }
  } catch {
    // Offline / resolve unavailable — still allow login against dynamic host
    return {
      slug,
      name: slug,
      status: 'unknown',
      baseUrl: base,
    }
  }
}

export async function login(params: {
  email: string
  password: string
  tenantSlug: string
  mfaCode?: string
  mfaToken?: string
}): Promise<LoginResult> {
  const client = getApiClient()
  const slug = params.tenantSlug.trim().toLowerCase()
  const { data } = await client.post(
    apiPath('/auth/login'),
    {
      email: params.email,
      password: params.password,
      tenantSlug: slug,
      mfaCode: params.mfaCode,
      mfaToken: params.mfaToken,
    },
    { headers: { 'X-Tenant-Slug': slug } },
  )

  const branding =
    mapTenantBranding(data) ||
    mapTenantBranding(data?.tenant_branding) ||
    mapTenantBranding(data?.tenantBranding)

  return {
    accessToken: data.access_token || data.accessToken || data.token,
    refreshToken: data.refresh_token || data.refreshToken || null,
    mfaRequired: Boolean(data.mfa_required ?? data.mfaRequired),
    mfaToken: data.mfa_token ?? data.mfaToken ?? null,
    mustChangePassword: Boolean(data.must_change_password ?? data.mustChangePassword),
    tenantBranding: branding,
    raw: data,
  }
}

export async function fetchMe() {
  const { data } = await getApiClient().get(apiPath('/auth/me'))
  return data
}

export async function fetchShell() {
  const { data } = await getApiClient().get(apiPath('/app/shell'))
  return data
}

export async function fetchAppearance() {
  const { data } = await getApiClient().get(apiPath('/settings/appearance'))
  return data
}

export async function logout() {
  try {
    await getApiClient().post(apiPath('/auth/logout'))
  } catch {
    /* ignore */
  }
}

export function debugApiTarget() {
  return getActiveBaseUrl()
}
