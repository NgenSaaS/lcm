import React, { createContext, useContext, useMemo } from 'react'
import { useColorScheme } from 'react-native'
import {
  AppearanceState,
  ThemeTokens,
  defaultAppearance,
  resolveTokens,
  motionScale,
} from './tokens'

type ThemeContextValue = {
  tokens: ThemeTokens
  appearance: AppearanceState
  setAppearance: (next: AppearanceState) => void
  motion: number
  isDark: boolean
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

export function ThemeProvider({
  appearance = defaultAppearance,
  onAppearanceChange,
  children,
}: {
  appearance?: AppearanceState
  onAppearanceChange?: (a: AppearanceState) => void
  children: React.ReactNode
}) {
  const system = useColorScheme()
  const systemDark = system === 'dark'
  const value = useMemo(() => {
    const tokens = resolveTokens(appearance, systemDark)
    const isDark =
      appearance.colorMode === 'system'
        ? systemDark
        : appearance.colorMode === 'dark'
    return {
      tokens,
      appearance,
      setAppearance: (next: AppearanceState) => onAppearanceChange?.(next),
      motion: motionScale(appearance.animationSpeed),
      isDark,
    }
  }, [appearance, systemDark, onAppearanceChange])

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme requires ThemeProvider')
  return ctx
}
