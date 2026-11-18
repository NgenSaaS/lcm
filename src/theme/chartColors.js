import { useCallback, useMemo } from 'react'
import { useAppStore } from '../store/useAppStore'
import { resolveMode } from './applyTheme'
import { isTricolorTheme } from './presets'

/**
 * Chart colours that follow the active theme.
 *
 * Charts were written with fixed Tailwind hexes. `chartColor(hex)` keeps those
 * hexes for every preset except Harbour, where each legacy colour maps onto the
 * three-colour palette (solid, then 60 % and 30 % steps) so series stay
 * distinguishable without a fourth colour.
 */
const NAVY = '#0a1f44'
const GOLD = '#d4af37'
const WHITE = '#ffffff'

const HARBOUR = {
  dark: {
    series: [GOLD, WHITE, 'rgba(212,175,55,0.6)', 'rgba(255,255,255,0.6)', 'rgba(212,175,55,0.3)', 'rgba(255,255,255,0.3)'],
    grid: 'rgba(255,255,255,0.18)',
    tick: WHITE,
    surface: NAVY,
    text: WHITE,
    cursor: 'rgba(212,175,55,0.12)',
  },
  light: {
    series: [NAVY, GOLD, 'rgba(10,31,68,0.6)', 'rgba(212,175,55,0.6)', 'rgba(10,31,68,0.3)', 'rgba(212,175,55,0.35)'],
    grid: 'rgba(10,31,68,0.15)',
    tick: NAVY,
    surface: WHITE,
    text: NAVY,
    cursor: 'rgba(10,31,68,0.06)',
  },
}

/** Legacy hex → slot in the Harbour palette. */
const LEGACY_SLOT = {
  '#2563eb': 0,
  '#3b82f6': 0,
  '#8b5cf6': 1,
  '#10b981': 2,
  '#059669': 2,
  '#0f766e': 1,
  '#22c55e': 2,
  '#f59e0b': 3,
  '#eab308': 3,
  '#ef4444': 4,
  '#94a3b8': 5,
}

export function chartTheme(themeId, mode) {
  if (!isTricolorTheme(themeId)) return null
  return HARBOUR[mode === 'light' ? 'light' : 'dark']
}

/** Map one legacy chart colour for the given theme (identity outside Harbour). */
export function chartColorFor(theme, value) {
  if (!theme || typeof value !== 'string') return value
  const v = value.toLowerCase()
  if (v === '#e2e8f0' || v === '#f1f5f9' || v === '#cbd5e1') return theme.grid
  if (v === '#64748b' || v === '#475569' || v === '#0f172a') return theme.tick
  if (v === '#fff' || v === '#ffffff') return theme.surface
  if (v.startsWith('rgba(37, 99, 235') || v.startsWith('rgba(37,99,235')) return theme.cursor
  if (v in LEGACY_SLOT) return theme.series[LEGACY_SLOT[v]]
  return value
}

/** Hook: `c(hex)` for chart props, plus tooltip/legend styles for the theme. */
export function useChartColors() {
  const themeId = useAppStore((s) => s.themeId)
  const colorMode = useAppStore((s) => s.colorMode)
  const theme = chartTheme(themeId, resolveMode(colorMode))
  const c = useCallback((value) => chartColorFor(theme, value), [theme])
  const tooltip = useMemo(
    () =>
      theme
        ? { background: theme.surface, color: theme.text, border: `1px solid ${theme.grid}`, boxShadow: 'none' }
        : null,
    [theme],
  )
  return { c, theme, tooltip }
}
