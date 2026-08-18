import { AppearanceState, defaultAppearance } from './tokens'

/** Corporate design configs injected after login (REQ-1.3 / REQ-1.4). */
export type TenantBranding = {
  primaryColor: string
  secondaryColor: string
  logoUrl: string | null
  applicationName?: string | null
}

/** FreightDesk defaults — never the old navy/gold splash palette. */
export const defaultBranding: TenantBranding = {
  primaryColor: '#2563eb',
  secondaryColor: '#475569',
  logoUrl: null,
  applicationName: null,
}

function asColor(raw: unknown): string {
  const s = String(raw ?? '').trim()
  return s.startsWith('#') || s.startsWith('rgb') ? s : ''
}

export function mapTenantBranding(raw: unknown): TenantBranding | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const nested =
    (r.tenant_branding as Record<string, unknown> | undefined) ||
    (r.tenantBranding as Record<string, unknown> | undefined) ||
    r

  const primary = asColor(nested.primary_color ?? nested.primaryColor ?? nested.primary)
  const secondary = asColor(nested.secondary_color ?? nested.secondaryColor ?? nested.secondary)
  const logo = (nested.logo_url ?? nested.logoUrl ?? null) as string | null

  if (!primary && !secondary && !logo) return null

  return {
    primaryColor: primary || defaultBranding.primaryColor,
    secondaryColor: secondary || defaultBranding.secondaryColor,
    logoUrl: logo,
    applicationName: (nested.application_name ?? nested.applicationName ?? null) as
      | string
      | null,
  }
}

export function appearanceFromBranding(
  branding: TenantBranding,
  base: AppearanceState = defaultAppearance,
): AppearanceState {
  return {
    ...base,
    primaryOverride: branding.primaryColor || base.primaryOverride,
    secondaryOverride: branding.secondaryColor || base.secondaryOverride,
  }
}
