import { describe, expect, it } from 'vitest'
import { DEFAULT_COLOR_MODE, resolveThemeVars } from './applyTheme'
import { DEFAULT_FONT_PAIR_ID } from './fontPairs'
import { DEFAULT_THEME_ID } from './presets'
import { contrastRatio } from './tokens'
import { HARBOUR_ICONS } from '../icons/harbour/harbourIcons'
import { NAV_TO_HARBOUR } from '../icons/harbour/navMap'

const NAVY = '#0a1f44'
const GOLD = '#d4af37'
const WHITE = '#ffffff'
const PALETTE = new Set([NAVY, GOLD, WHITE])

/** Ink tokens that must stay on the three-colour palette. */
const INK_KEYS = [
  'primary', 'primaryContrast', 'accent', 'accentContrast', 'text', 'textMuted', 'link',
  'bg', 'surface', 'card', 'sidebar', 'sidebarText', 'sidebarActiveText', 'border',
  'headerText', 'icon', 'dangerContrast', 'successContrast', 'textInverse',
]
const cssVar = (k) => `--lcm-${k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`

describe('Harbour default theme', () => {
  it('is the default preset, in navy (dark) mode, with Open Sans', () => {
    expect(DEFAULT_THEME_ID).toBe('harbour')
    expect(DEFAULT_COLOR_MODE).toBe('dark')
    expect(DEFAULT_FONT_PAIR_ID).toBe('openSans')
    const r = resolveThemeVars({})
    expect(r.preset.id).toBe('harbour')
    expect(r.mode).toBe('dark')
    expect(r.vars['--lcm-bg']).toBe(NAVY)
    expect(r.vars['--lcm-font-sans']).toContain('Open Sans')
  })

  for (const mode of ['dark', 'light']) {
    it(`keeps ${mode === 'dark' ? 'navy' : 'white'} theme inks on navy/gold/white`, () => {
      const { vars } = resolveThemeVars({ themeId: 'harbour', colorMode: mode })
      for (const k of INK_KEYS) {
        expect(PALETTE.has(String(vars[cssVar(k)]).toLowerCase()), `${k}=${vars[cssVar(k)]}`).toBe(true)
      }
    })
  }

  it('never puts gold text on white, and text contrast passes AA', () => {
    const light = resolveThemeVars({ themeId: 'harbour', colorMode: 'light' }).vars
    expect(light['--lcm-text']).toBe(NAVY)
    expect(light['--lcm-link']).toBe(NAVY)
    expect(contrastRatio(NAVY, WHITE)).toBeGreaterThan(7)
    expect(contrastRatio(NAVY, GOLD)).toBeGreaterThan(4.5)
    const dark = resolveThemeVars({ themeId: 'harbour', colorMode: 'dark' }).vars
    expect(dark['--lcm-primary-contrast']).toBe(NAVY)
  })
})

describe('Harbour icons', () => {
  it('ships shape data only, no curves or embedded metadata', () => {
    for (const [name, icon] of Object.entries(HARBOUR_ICONS)) {
      expect(icon.shapes.length, name).toBeGreaterThan(0)
      for (const s of icon.shapes) {
        if (s.t === 'p') expect(s.d, name).not.toMatch(/[aAcCqQsStT]/)
      }
    }
    expect(JSON.stringify(HARBOUR_ICONS)).not.toMatch(/c2pa|metadata|<svg/i)
  })

  it('covers every nav icon key', () => {
    for (const name of Object.values(NAV_TO_HARBOUR)) expect(HARBOUR_ICONS[name], name).toBeTruthy()
    for (const key of ['dashboard', 'enquiries', 'quotations', 'invoices', 'clients', 'settings', 'help', 'login', 'logout']) {
      expect(HARBOUR_ICONS[NAV_TO_HARBOUR[key]], key).toBeTruthy()
    }
  })
})

describe('Harbour chart colours', () => {
  it('maps legacy chart hexes onto the palette and leaves other presets alone', async () => {
    const { chartTheme, chartColorFor } = await import('./chartColors')
    const navy = chartTheme('harbour', 'dark')
    expect(chartColorFor(navy, '#2563eb')).toBe(GOLD)
    expect(chartColorFor(navy, '#64748b')).toBe(WHITE)
    const white = chartTheme('harbour', 'light')
    expect(chartColorFor(white, '#2563eb')).toBe(NAVY)
    expect(chartColorFor(white, '#64748b')).toBe(NAVY)
    expect(chartColorFor(chartTheme('freightDesk', 'light'), '#2563eb')).toBe('#2563eb')
  })
})

describe('Lanes, Desk and Manifest presets', () => {
  for (const id of ['lanes', 'desk', 'manifest']) {
    for (const mode of ['dark', 'light']) {
      it(`${id} (${mode}) keeps every ink on navy / gold / white`, () => {
        const { vars, preset } = resolveThemeVars({ themeId: id, colorMode: mode })
        expect(preset.id).toBe(id)
        expect(preset.tricolor).toBe(true)
        for (const k of INK_KEYS) {
          expect(PALETTE.has(String(vars[cssVar(k)]).toLowerCase()), `${id}/${mode} ${k}=${vars[cssVar(k)]}`).toBe(true)
        }
        if (mode === 'light') {
          expect(vars['--lcm-text']).toBe(NAVY)
          expect(vars['--lcm-link']).toBe(NAVY)
        }
      })
    }
  }

  it('bring their own typeface and preferred mode, while Harbour navy stays the default', async () => {
    const { getPreset, isTricolorTheme } = await import('./presets')
    expect(DEFAULT_THEME_ID).toBe('harbour')
    expect(DEFAULT_COLOR_MODE).toBe('dark')
    expect(getPreset('lanes').fontPairId).toBe('ibmPlex')
    expect(getPreset('desk').fontPairId).toBe('geist')
    expect(getPreset('desk').preferredMode).toBe('light')
    expect(getPreset('manifest').fontPairId).toBe('archivo')
    expect(isTricolorTheme('harbour') && isTricolorTheme('desk')).toBe(true)
    expect(isTricolorTheme('freightDesk')).toBe(false)
    const r = resolveThemeVars({ themeId: 'manifest', fontPairId: 'archivo' })
    expect(r.vars['--lcm-font-sans']).toContain('Archivo')
  })
})

describe('Bundled fonts', () => {
  it('the three-colour themes never request Google Fonts', () => {
    for (const [themeId, fontPairId] of [['harbour', 'openSans'], ['lanes', 'ibmPlex'], ['desk', 'geist'], ['manifest', 'archivo']]) {
      const r = resolveThemeVars({ themeId, fontPairId })
      expect(r.googleFonts, themeId).toBe('')
      expect(r.fontPair.selfHosted, themeId).toBe(true)
    }
    // an optional pair still loads on demand
    expect(resolveThemeVars({ themeId: 'harbour', fontPairId: 'inter' }).googleFonts).toContain('Inter')
  })
})

describe('Font Awesome → Harbour map', () => {
  it('points only at icons that exist', async () => {
    const { FA_TO_HARBOUR } = await import('../icons/harbour/faMap')
    for (const [fa, hb] of Object.entries(FA_TO_HARBOUR)) expect(HARBOUR_ICONS[hb], `${fa} → ${hb}`).toBeTruthy()
  })
})
