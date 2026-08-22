/**
 * NgenSaaS static brand assets (same-origin under /public).
 * Apex / marketing host only (ngensaas.shop) — not used as tenant defaults.
 */

export const BRAND_COLORS = {
  primary: '#1E90FF',
  danger: '#FF1E2A',
  navy: '#0B2B5B',
  lightBlue: '#E6F4FF',
  gray: '#F2F6FB',
}

export const BRAND_LOGO_HORIZONTAL = '/images/brand/logo-horizontal.png'
export const BRAND_LOGO_STACKED = '/images/brand/logo-stacked.png'
export const BRAND_LOGO_WORDMARK = '/images/brand/logo-wordmark.png'
export const BRAND_LOGO_ON_DARK = '/images/brand/logo-on-dark.png'
export const BRAND_LOGO_ON_LIGHT = '/images/brand/logo-on-light.png'
/** Clean cropped horizontal mark (no kit labels) — preferred for light chrome / header. */
export const BRAND_LOGO_HEADER = '/images/brand/logo-header.png?v=3'
export const BRAND_LOGO_TRANSPARENT = '/images/brand/logo-header.png?v=3'
export const BRAND_ICON = '/images/brand/icon-mark.png'
export const BRAND_BANNER = '/images/brand/banner-header.png'

export const BRAND_FAVICON = '/favicon-32x32.png'
export const BRAND_FAVICON_16 = '/favicon-16x16.png'
export const BRAND_FAVICON_32 = '/favicon-32x32.png'
export const BRAND_FAVICON_180 = '/favicon-256x256.png'

export const BRAND_TAGLINE = 'A Custom Built Logistics Specific Multitenant CRM'

/** Default logo for apex/marketing host when no applicationLogoUrl is set. */
export function defaultBrandLogoUrl({ onDark = false } = {}) {
  // Always use the clean transparent header mark — on-dark kit card had a baked border.
  void onDark
  return BRAND_LOGO_HEADER
}
