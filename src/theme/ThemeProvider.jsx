/**
 * Syncs appearance state to the DOM and resolves `system` colour mode.
 *
 * Renders nothing and holds no theme state of its own: the store is the single
 * source of truth and `applyThemeToDocument` is the only writer. Mounted once
 * near the app root so a preset change costs one style write, not a render pass.
 */
import { useEffect } from 'react'
import { useAppStore } from '../store/useAppStore'
import { applyThemeToDocument } from './applyTheme'
import { useSystemPrefersDark } from './useSystemColorScheme'

export function ThemeProvider({ children = null }) {
  const themeId = useAppStore((s) => s.themeId)
  const fontPairId = useAppStore((s) => s.fontPairId)
  const colorMode = useAppStore((s) => s.colorMode)
  const density = useAppStore((s) => s.density)
  const animationSpeed = useAppStore((s) => s.animationSpeed)
  const themeOverrides = useAppStore((s) => s.themeOverrides)
  const prefersDark = useSystemPrefersDark()

  useEffect(() => {
    applyThemeToDocument({
      themeId,
      fontPairId,
      colorMode,
      density,
      animationSpeed,
      overrides: themeOverrides,
      prefersDark,
    })
  }, [themeId, fontPairId, colorMode, density, animationSpeed, themeOverrides, prefersDark])

  return children
}
