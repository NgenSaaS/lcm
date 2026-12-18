/**
 * @deprecated Superseded by the theme engine (`./presets`, `./applyTheme`).
 *
 * Kept as a thin adapter so persisted `chromeTheme` values and any remaining
 * call sites resolve onto preset ids. New code should use `themeId` +
 * `applyThemeToDocument`.
 */
import { DEFAULT_THEME_ID, THEME_PRESETS, normalizeThemeId } from './presets'
import { applyThemeToDocument } from './applyTheme'

export const CHROME_THEME_FREIGHT_DESK = DEFAULT_THEME_ID
export const CHROME_THEME_VUESTIC = 'tailAdmin'

/** @deprecated Use `THEME_PRESETS`. */
export const CHROME_THEME_OPTIONS = THEME_PRESETS.map((p) => ({
  value: p.id,
  label: p.label,
  description: p.description,
}))

/** @deprecated Use `normalizeThemeId`. */
export const normalizeChromeTheme = normalizeThemeId

/** @deprecated Use `applyThemeToDocument`. Preserves the mode already on `<html>`. */
export function applyChromeThemeToDocument(chromeTheme) {
  const colorMode =
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
      ? 'dark'
      : 'light'
  applyThemeToDocument({ themeId: normalizeThemeId(chromeTheme), colorMode })
}
