import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { isApiMode } from '../../services/apiMode'
import { apiGetPublicBranding } from '../../services/crmApi'
import { defaultAppBranding, normalizeAppBranding } from '../../services/appBranding'
import { useAppStore } from '../../store/useAppStore'
import { selectIsAuthenticated } from '../../utils/authSession'
import { isMarketingHost } from '../../utils/marketingHost'
import { normalizeFontPairId } from '../../theme/fontPairs'
import { normalizeThemeId, presetFontPairId } from '../../theme/presets'
import { normalizeColorMode } from '../../theme/applyTheme'
import { normalizeAnimationSpeed, normalizeDensity } from '../../theme/tokens'

function brandingHasContent(raw) {
  if (!raw || typeof raw !== 'object') return false
  return Boolean(
    String(raw.applicationName || '').trim() ||
      String(raw.applicationLogoUrl || '').trim() ||
      String(raw.faviconUrl || '').trim() ||
      String(raw.companyLogoUrl || '').trim(),
  )
}

function applyAppearanceFromPublic(appearance, set) {
  if (!appearance || typeof appearance !== 'object') return
  const patch = {}
  if (appearance.themeId) {
    patch.themeId = normalizeThemeId(appearance.themeId)
    patch.chromeTheme = normalizeThemeId(appearance.themeId)
  }
  if (appearance.colorMode) patch.colorMode = normalizeColorMode(appearance.colorMode)
  if (appearance.fontPairId) patch.fontPairId = normalizeFontPairId(appearance.fontPairId)
  else if (appearance.themeId) {
    const pf = presetFontPairId(appearance.themeId)
    if (pf) patch.fontPairId = normalizeFontPairId(pf)
  }
  if (appearance.density) patch.density = normalizeDensity(appearance.density)
  if (appearance.animationSpeed) {
    patch.animationSpeed = normalizeAnimationSpeed(appearance.animationSpeed)
  }
  if (appearance.primaryOverride) {
    patch.themeOverrides = {
      light: { primary: appearance.primaryOverride },
      dark: { primary: appearance.primaryOverride },
    }
  }
  if (Object.keys(patch).length) set(patch)
}

/** Load server branding on the login / public shell before auth (new browser, private window). */
export function PublicBrandingBootstrap() {
  const isAuthed = useAppStore(selectIsAuthenticated)
  const setAppBranding = useAppStore((s) => s.setAppBranding)
  const resetAppearance = useAppStore((s) => s.resetAppearance)
  const setState = useAppStore.setState
  const navigate = useNavigate()
  const location = useLocation()

  useEffect(() => {
    if (!isApiMode() || isAuthed) return
    if (location.pathname === '/workspace-not-found') return
    const marketing = isMarketingHost()
    let cancelled = false
    void (async () => {
      try {
        const b = await apiGetPublicBranding()
        if (cancelled) return

        if (marketing && !brandingHasContent(b)) {
          // No platform branding yet — keep shipped marketing theme / name.
          setAppBranding(defaultAppBranding())
          resetAppearance()
          return
        }

        setAppBranding(normalizeAppBranding(b))
        if (b?.appearance && !useAppStore.getState().appearanceUserSet) {
          applyAppearanceFromPublic(b.appearance, setState)
        }
      } catch (err) {
        const status = err?.response?.status
        if (status === 404) {
          if (marketing) {
            if (!cancelled) {
              setAppBranding(defaultAppBranding())
              resetAppearance()
            }
            return
          }
          if (!cancelled) navigate('/workspace-not-found', { replace: true })
          return
        }
        if (marketing && !cancelled) {
          setAppBranding(defaultAppBranding())
          resetAppearance()
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [
    isAuthed,
    setAppBranding,
    resetAppearance,
    setState,
    navigate,
    location.pathname,
  ])

  return null
}
