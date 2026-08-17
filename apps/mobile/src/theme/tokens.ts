/** CRED-inspired FreightDesk tokens (sharp edges, number-first hierarchy). */

export type ColorMode = 'light' | 'dark' | 'system'

export type ThemeTokens = {
  primary: string
  primaryContrast: string
  secondary: string
  bg: string
  surface: string
  surfaceElevated: string
  border: string
  text: string
  textMuted: string
  success: string
  warning: string
  danger: string
  editAction: string
  radius: number
  radiusSm: number
}

export const RADIUS = 2

export const lightTokens: ThemeTokens = {
  primary: '#1A365D',
  primaryContrast: '#ffffff',
  secondary: '#D69E2E',
  bg: '#eef1f6',
  surface: '#ffffff',
  surfaceElevated: '#ffffff',
  border: '#e2e8f0',
  text: '#0f172a',
  textMuted: '#556174',
  success: '#15803d',
  warning: '#b45309',
  danger: '#dc2626',
  editAction: '#2563eb',
  radius: RADIUS,
  radiusSm: 0,
}

export const darkTokens: ThemeTokens = {
  primary: '#3b82f6',
  primaryContrast: '#0f172a',
  secondary: '#D69E2E',
  bg: '#0b1220',
  surface: '#111827',
  surfaceElevated: '#1e293b',
  border: '#334155',
  text: '#f8fafc',
  textMuted: '#94a3b8',
  success: '#34d399',
  warning: '#fbbf24',
  danger: '#f87171',
  editAction: '#60a5fa',
  radius: RADIUS,
  radiusSm: 0,
}

export type AppearanceState = {
  themeId: string
  colorMode: ColorMode
  fontPairId?: string | null
  density?: string
  animationSpeed?: 'fast' | 'normal' | 'slow'
  primaryOverride?: string | null
  secondaryOverride?: string | null
}

export const defaultAppearance: AppearanceState = {
  themeId: 'freightDesk',
  colorMode: 'light',
  density: 'comfortable',
  animationSpeed: 'normal',
  primaryOverride: null,
  secondaryOverride: null,
}

export function resolveTokens(
  appearance: AppearanceState,
  systemDark: boolean,
): ThemeTokens {
  const mode =
    appearance.colorMode === 'system'
      ? systemDark
        ? 'dark'
        : 'light'
      : appearance.colorMode
  const base = mode === 'dark' ? { ...darkTokens } : { ...lightTokens }
  if (appearance.primaryOverride) {
    base.primary = appearance.primaryOverride
  }
  if (appearance.secondaryOverride) {
    base.secondary = appearance.secondaryOverride
  }
  return base
}

export function motionScale(speed?: string): number {
  if (speed === 'fast') return 0.7
  if (speed === 'slow') return 1.4
  return 1
}
