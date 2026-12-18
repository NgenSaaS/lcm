/** NgenSaaS Field tokens — kit colors, zero-radius FreightDesk layout. */

import { FONT } from './fonts'

export type ColorMode = 'light' | 'dark' | 'system'

export type ThemeTokens = {
  primary: string
  primaryContrast: string
  primarySoft: string
  secondary: string
  accent: string
  navy: string
  brandRed: string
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
  fontSans?: string
  fontSansMedium?: string
  fontSansBold?: string
  fontMono?: string
}

export const RADIUS = 0

export const BRAND = {
  primary: '#1E90FF',
  danger: '#FF1E2A',
  navy: '#0B2B5B',
  lightBlue: '#E6F4FF',
  gray: '#F2F6FB',
  wordmarkNgenLight: '#0B2B5B',
  wordmarkNgenDark: '#FFFFFF',
  wordmarkSaas: '#FF1E2A',
}

const fonts = {
  fontSans: FONT.sans,
  fontSansMedium: FONT.sansMedium,
  fontSansBold: FONT.sansBold,
  fontMono: FONT.mono,
}

export const lightTokens: ThemeTokens = {
  primary: BRAND.primary,
  primaryContrast: '#ffffff',
  primarySoft: BRAND.lightBlue,
  secondary: '#475569',
  accent: BRAND.navy,
  navy: BRAND.navy,
  brandRed: BRAND.danger,
  bg: BRAND.gray,
  surface: '#ffffff',
  surfaceElevated: '#ffffff',
  border: '#e2e8f0',
  text: BRAND.navy,
  textMuted: '#556174',
  icon: '#64748b',
  success: '#15803d',
  warning: '#b45309',
  danger: BRAND.danger,
  editAction: BRAND.primary,
  radius: RADIUS,
  radiusSm: 0,
  ...fonts,
}

export const darkTokens: ThemeTokens = {
  primary: '#4AA3FF',
  primaryContrast: '#0B2B5B',
  primarySoft: '#16345F',
  secondary: '#94a3b8',
  accent: '#7EB8FF',
  navy: BRAND.navy,
  brandRed: '#FF4D56',
  bg: '#0B1A36',
  surface: '#122445',
  surfaceElevated: '#163056',
  border: '#1E3A66',
  text: '#F0F6FF',
  textMuted: '#9BB0CC',
  icon: '#9BB0CC',
  success: '#34d399',
  warning: '#fbbf24',
  danger: '#FF4D56',
  editAction: '#7EB8FF',
  radius: RADIUS,
  radiusSm: 0,
  ...fonts,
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
  themeId: 'ngenSaaS',
  colorMode: 'light',
  density: 'comfortable',
  animationSpeed: 'normal',
  primaryOverride: null,
  secondaryOverride: null,
}

export function resolveTokens(appearance: AppearanceState, systemDark: boolean): ThemeTokens {
  const mode =
    appearance.colorMode === 'system' ? (systemDark ? 'dark' : 'light') : appearance.colorMode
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
