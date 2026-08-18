/** FreightDesk tokens — match the Alpha web CRM (zero radius, blue primary). */

export type ColorMode = 'light' | 'dark' | 'system'

export type ThemeTokens = {
  primary: string
  primaryContrast: string
  primarySoft: string
  secondary: string
  accent: string
  bg: string
  surface: string
  surfaceElevated: string
  border: string
  text: string
  textMuted: string
  icon: string
  success: string
  warning: string
  danger: string
  editAction: string
  radius: number
  radiusSm: number
}

export const RADIUS = 0

export const lightTokens: ThemeTokens = {
  primary: '#2563eb',
  primaryContrast: '#ffffff',
  primarySoft: '#eff6ff',
  secondary: '#475569',
  accent: '#0f766e',
  bg: '#eef1f6',
  surface: '#ffffff',
  surfaceElevated: '#ffffff',
  border: '#e2e8f0',
  text: '#0f172a',
  textMuted: '#556174',
  icon: '#64748b',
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
  primarySoft: '#1e293b',
  secondary: '#94a3b8',
  accent: '#2dd4bf',
  bg: '#13161b',
  surface: '#191d24',
  surfaceElevated: '#1f242d',
  border: '#2a2f3d',
  text: '#f0f2f7',
  textMuted: '#8891a8',
  icon: '#8891a8',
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
    base.editAction = appearance.primaryOverride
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
