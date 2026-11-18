import { describe, expect, it } from 'vitest'
import {
  COLOR_TOKEN_KEYS,
  contrastRatio,
  deriveTokens,
  ensureContrast,
  mixHex,
  motionVars,
  normalizeDensity,
  normalizeHex,
  readableInkOn,
} from './tokens'
import {
  DEFAULT_COLOR_MODE,
  normalizeColorMode,
  resolveMode,
  resolveThemeVars,
  sanitizeOverrides,
} from './applyTheme'
import { DEFAULT_THEME_ID, THEME_IDS, normalizeThemeId } from './presets'
import { PRIMARY_PALETTES, matchPrimaryPalette } from './primaryPalettes'
import {
  DEFAULT_FONT_PAIR_ID,
  normalizeFontPairId,
  resolveFontPair,
} from './fontPairs'

describe('colour utilities', () => {
  it('expands and lowercases shorthand hex, falling back on junk', () => {
    expect(normalizeHex('#ABC')).toBe('#aabbcc')
    expect(normalizeHex('not-a-colour', '#123456')).toBe('#123456')
  })

  it('mixes towards the target colour', () => {
    expect(mixHex('#000000', '#ffffff', 0)).toBe('#000000')
    expect(mixHex('#000000', '#ffffff', 1)).toBe('#ffffff')
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080')
  })

  it('picks the ink with the better contrast', () => {
    expect(readableInkOn('#ffffff')).toBe('#0f172a')
    expect(readableInkOn('#0f172a')).toBe('#ffffff')
  })

  it('lifts foreground until it clears the requested ratio', () => {
    const lifted = ensureContrast('#1666d8', '#1e2437', 4.5)
    expect(contrastRatio(lifted, '#1e2437')).toBeGreaterThanOrEqual(4.5)
  })
})

describe('token derivation', () => {
  it('derives hover, soft, contrast and ink from a single primary', () => {
    const tokens = deriveTokens({ primary: '#2563eb', surface: '#ffffff' }, { mode: 'light' })
    expect(tokens.primaryHover).not.toBe(tokens.primary)
    expect(tokens.primarySoft).not.toBe(tokens.primary)
    expect(tokens.primaryContrast).toBe('#ffffff')
    expect(contrastRatio(tokens.primaryInk, tokens.primarySoft)).toBeGreaterThanOrEqual(4.5)
  })

  it('keeps sidebar ink readable when the panel is dark in light mode', () => {
    const tokens = deriveTokens(
      { primary: '#1666d8', surface: '#ffffff', sidebar: '#1e2437', text: '#0f172a' },
      { mode: 'light' },
    )
    expect(contrastRatio(tokens.sidebarText, tokens.sidebar)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(tokens.sidebarBrand, tokens.sidebar)).toBeGreaterThanOrEqual(4.5)
  })

  it('scales hover step with hover intensity', () => {
    const soft = deriveTokens({ primary: '#2563eb' }, { mode: 'light', hoverIntensity: 0.4 })
    const hard = deriveTokens({ primary: '#2563eb' }, { mode: 'light', hoverIntensity: 1.6 })
    expect(contrastRatio(hard.primaryHover, '#2563eb')).toBeGreaterThan(
      contrastRatio(soft.primaryHover, '#2563eb'),
    )
  })
})

describe('motion', () => {
  it('keeps durations inside the house range and orders them', () => {
    for (const speed of ['fast', 'normal', 'slow']) {
      const vars = motionVars(speed)
      const ms = (v) => Number.parseInt(v, 10)
      expect(ms(vars.motionFast)).toBeLessThan(ms(vars.motionMedium))
      expect(ms(vars.motionMedium)).toBeLessThan(ms(vars.motionSlow))
      expect(ms(vars.motionSlow)).toBeLessThanOrEqual(420)
    }
  })
})

describe('theme resolution', () => {
  it('normalizes unknown ids and legacy chrome values', () => {
    expect(normalizeThemeId('nope')).toBe(DEFAULT_THEME_ID)
    expect(normalizeThemeId('freightDesk')).toBe('freightDesk')
    expect(normalizeThemeId('vuestic')).toBe('tailAdmin')
  })

  it('resolves system mode against the OS preference', () => {
    expect(resolveMode('system', true)).toBe('dark')
    expect(resolveMode('system', false)).toBe('light')
    expect(resolveMode('dark', false)).toBe('dark')
    expect(normalizeColorMode('sepia')).toBe(DEFAULT_COLOR_MODE)
  })

  it('emits every token as an --lcm-* variable for all presets and modes', () => {
    for (const themeId of THEME_IDS) {
      for (const colorMode of ['light', 'dark']) {
        const { vars, tokens } = resolveThemeVars({ themeId, colorMode })
        expect(vars['--lcm-primary']).toBe(tokens.primary)
        expect(vars['--lcm-table-hover']).toBe(tokens.tableHover)
        expect(vars['--lcm-density-row-h']).toBeTruthy()
        expect(vars['--lcm-motion-ease']).toContain('cubic-bezier')
        // Legacy aliases keep un-migrated screens theme-aware.
        expect(vars['--color-va-blue']).toBe(tokens.primary)
      }
    }
  })

  it('layers overrides on top of the preset for that mode only', () => {
    const overrides = { light: { primary: '#a21caf' } }
    const light = resolveThemeVars({ themeId: 'freightDesk', colorMode: 'light', overrides })
    const dark = resolveThemeVars({ themeId: 'freightDesk', colorMode: 'dark', overrides })
    expect(light.tokens.primary).toBe('#a21caf')
    expect(dark.tokens.primary).not.toBe('#a21caf')
  })

  it('applies density without touching colour', () => {
    const roomy = resolveThemeVars({ themeId: 'freightDesk', density: 'comfortable' })
    const dense = resolveThemeVars({ themeId: 'freightDesk', density: 'dense' })
    expect(roomy.vars['--lcm-density-row-h']).not.toBe(dense.vars['--lcm-density-row-h'])
    expect(roomy.tokens.primary).toBe(dense.tokens.primary)
    expect(normalizeDensity('roomy')).toBe('comfortable')
  })

  it('keeps IBM Plex selectable and lets fontPairId override the typeface', () => {
    const def = resolveThemeVars({ themeId: 'freightDesk', fontPairId: 'ibmPlex' })
    expect(def.fontPairId).toBe('ibmPlex')
    expect(def.vars['--lcm-font-sans']).toContain('IBM Plex Sans')
    expect(def.vars['--font-sans']).toContain('IBM Plex Sans')
    expect(def.googleFonts).toBe('') // bundled (theme/selfHostedFonts.js), no Google request

    const inter = resolveThemeVars({ themeId: 'freightDesk', fontPairId: 'inter' })
    expect(inter.fontPairId).toBe('inter')
    expect(inter.vars['--lcm-font-sans']).toContain('Inter')
    expect(inter.vars['--lcm-font-sans']).not.toContain('IBM Plex Sans')
    expect(inter.googleFonts).toContain('Inter')
  })

  it('falls back unknown fontPairId to the Open Sans default', () => {
    expect(normalizeFontPairId('comicSans')).toBe(DEFAULT_FONT_PAIR_ID)
    expect(resolveFontPair('nope').sans).toContain('Open Sans')
    const resolved = resolveThemeVars({ themeId: 'metronic', fontPairId: 'garbage' })
    expect(resolved.fontPairId).toBe('openSans')
    expect(resolved.vars['--lcm-font-sans']).toContain('Open Sans')
  })
})

describe('override persistence', () => {
  it('drops unknown keys, junk values and empty modes', () => {
    const clean = sanitizeOverrides({
      light: { primary: '#ff0000', bogus: '#00ff00', hoverIntensity: '1.2' },
      dark: { primary: 'nonsense' },
      sepia: { primary: '#000000' },
    })
    expect(clean.light).toEqual({ primary: '#ff0000', hoverIntensity: 1.2 })
    expect(clean.dark).toBeUndefined()
    expect(clean.sepia).toBeUndefined()
  })

  it('accepts every documented colour token key', () => {
    const all = Object.fromEntries(COLOR_TOKEN_KEYS.map((k) => [k, '#123456']))
    expect(Object.keys(sanitizeOverrides({ light: all }).light)).toHaveLength(
      COLOR_TOKEN_KEYS.length,
    )
  })
})

describe('brand palettes', () => {
  it('round-trips through the reverse lookup', () => {
    for (const palette of PRIMARY_PALETTES) {
      expect(matchPrimaryPalette(palette.light, 'light')).toBe(palette.id)
      expect(matchPrimaryPalette(palette.dark, 'dark')).toBe(palette.id)
    }
  })

  it('keeps link text readable on every preset surface', () => {
    for (const themeId of THEME_IDS) {
      for (const mode of ['light', 'dark']) {
        for (const palette of PRIMARY_PALETTES) {
          const { tokens } = resolveThemeVars({
            themeId,
            colorMode: mode,
            overrides: { [mode]: { primary: palette[mode], link: palette[mode] } },
          })
          expect(contrastRatio(tokens.link, tokens.surface)).toBeGreaterThanOrEqual(4.5)
        }
      }
    }
  })
})
