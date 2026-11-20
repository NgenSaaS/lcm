import { useEffect } from 'react'
import { useAppBranding } from '../../hooks/useAppBranding'
import { useAppStore } from '../../store/useAppStore'
import { resolveFontPair } from '../../theme/fontPairs'
import { isMarketingHost } from '../../utils/marketingHost'
import { BRAND_COLORS } from '../../config/brandAssets'

const LCM_PRIMARY = BRAND_COLORS.primary
const LCM_PRIMARY_HOVER = '#1873CC'
const LCM_DANGER = BRAND_COLORS.danger
const LCM_DANGER_HOVER = '#D41924'

function darkenHex(hex, amount = 0.12) {
  const raw = String(hex || '').replace('#', '')
  if (!/^[0-9a-fA-F]{6}$/.test(raw)) return LCM_PRIMARY_HOVER
  const n = parseInt(raw, 16)
  const r = Math.max(0, Math.round(((n >> 16) & 255) * (1 - amount)))
  const g = Math.max(0, Math.round(((n >> 8) & 255) * (1 - amount)))
  const b = Math.max(0, Math.round((n & 255) * (1 - amount)))
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`
}

/**
 * Maps platform/public branding + appearance onto marketing CSS tokens.
 * When branding is empty, restores the NgenSaaS kit blue/red + Poppins look.
 */
export function MarketingBrandingSync() {
  const { name, logoUrl, faviconUrl } = useAppBranding()
  const fontPairId = useAppStore((s) => s.fontPairId)
  const themeOverrides = useAppStore((s) => s.themeOverrides)
  const primaryOverride =
    themeOverrides?.light?.primary || themeOverrides?.dark?.primary || ''

  useEffect(() => {
    if (typeof document === 'undefined' || !isMarketingHost()) return undefined
    const root = document.documentElement
    const primary = String(primaryOverride || '').trim() || LCM_PRIMARY
    const hover = primaryOverride ? darkenHex(primary) : LCM_PRIMARY_HOVER
    // Thin Inter Tight for the marketing site (self-hosted); theme pair as fallback.
    const pair = resolveFontPair(fontPairId)
    const sans = `'Inter Tight Variable', 'Inter Tight', ${pair.sans}, system-ui, sans-serif`

    root.style.setProperty('--lcm-primary', primary)
    root.style.setProperty('--lcm-primary-hover', hover)
    root.style.setProperty('--lcm-danger', LCM_DANGER)
    root.style.setProperty('--lcm-danger-hover', LCM_DANGER_HOVER)
    root.style.setProperty('--lcm-navy', BRAND_COLORS.navy)
    root.style.setProperty('--lcm-bg', BRAND_COLORS.gray)
    root.style.setProperty('--font-lcm-sans', sans)
    root.style.setProperty('--color-va-brand-word-1', primary)
    root.style.setProperty('--color-va-brand-word-2', LCM_DANGER)

    return () => {
      root.style.removeProperty('--lcm-primary')
      root.style.removeProperty('--lcm-primary-hover')
      root.style.removeProperty('--lcm-danger')
      root.style.removeProperty('--lcm-danger-hover')
      root.style.removeProperty('--lcm-navy')
      root.style.removeProperty('--lcm-bg')
      root.style.removeProperty('--font-lcm-sans')
      root.style.removeProperty('--color-va-brand-word-1')
      root.style.removeProperty('--color-va-brand-word-2')
    }
  }, [fontPairId, primaryOverride, name, logoUrl, faviconUrl])

  return null
}
