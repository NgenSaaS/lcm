/** @typedef {{ applicationName?: string, applicationLogoUrl?: string, faviconUrl?: string, companyLogoUrl?: string, documentHeader?: string }} AppBranding */

export const DEFAULT_APP_NAME = 'Logistics CRM'

export function defaultAppBranding() {
  return {
    applicationName: '',
    applicationLogoUrl: '',
    faviconUrl: '',
    companyLogoUrl: '',
    documentHeader: '',
  }
}

/** @param {Partial<AppBranding> | null | undefined} raw */
export function normalizeAppBranding(raw) {
  const d = defaultAppBranding()
  if (!raw || typeof raw !== 'object') return d
  return {
    applicationName: String(raw.applicationName ?? '').trim(),
    applicationLogoUrl: String(raw.applicationLogoUrl ?? '').trim(),
    faviconUrl: String(raw.faviconUrl ?? '').trim(),
    companyLogoUrl: String(raw.companyLogoUrl ?? '').trim(),
    documentHeader: String(raw.documentHeader ?? '').trim(),
  }
}

/** @param {Partial<AppBranding> | null | undefined} b */
export function displayAppName(b) {
  const n = normalizeAppBranding(b).applicationName
  return n || DEFAULT_APP_NAME
}

/**
 * Split application name for sidebar: line 1 (blue) + line 2 (red), centered stack.
 * @param {string} [name]
 * @returns {{ line1: string, line2: string }}
 */
export function splitAppNameForSidebar(name) {
  const raw = String(name || DEFAULT_APP_NAME).trim()
  if (!raw) return { line1: 'Logistics', line2: 'CRM' }

  const space = raw.indexOf(' ')
  if (space > 0) {
    return { line1: raw.slice(0, space), line2: raw.slice(space + 1).trim() }
  }

  const camel = raw.match(/^(.+?)([A-Z][a-z][a-zA-Z]*)$/)
  if (camel?.[1] && camel[2]) {
    return { line1: camel[1], line2: camel[2] }
  }

  if (raw.length > 4) {
    const half = Math.ceil(raw.length / 2)
    return { line1: raw.slice(0, half), line2: raw.slice(half) }
  }

  return { line1: raw, line2: '' }
}

/** First letters of each sidebar name line (e.g. FreightDesk → F, D). */
export function getSidebarInitials(name) {
  const { line1, line2 } = splitAppNameForSidebar(name)
  const initial1 = (line1.charAt(0) || 'F').toUpperCase()
  const initial2 = (line2.charAt(0) || line1.charAt(1) || 'D').toUpperCase()
  return { initial1, initial2 }
}

/** Logo used on PDFs: document override, else application logo. */
export function resolveDocumentLogoUrl(b) {
  const x = normalizeAppBranding(b)
  return x.companyLogoUrl || x.applicationLogoUrl || ''
}

/** @param {Record<string, unknown> | null | undefined} templateBranding */
export function mergeEmailBranding(templateBranding, appBranding) {
  const app = normalizeAppBranding(appBranding)
  const t = templateBranding && typeof templateBranding === 'object' ? templateBranding : {}
  const name = String(t.companyName ?? '').trim() || displayAppName(app)
  const logoUrl = String(t.logoUrl ?? '').trim() || app.applicationLogoUrl || app.companyLogoUrl || ''
  return {
    ...t,
    companyName: name,
    logoUrl,
    logoAlt: String(t.logoAlt ?? '').trim() || name || 'Logo',
    logoMaxWidthPx: Math.min(320, Math.max(80, Number(t.logoMaxWidthPx) || 160)),
  }
}
