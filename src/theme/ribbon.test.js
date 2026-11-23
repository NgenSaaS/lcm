import { describe, expect, it } from 'vitest'
import { getPreset, THEME_IDS, DEFAULT_THEME_ID } from './presets/index.js'
import { resolveThemeVars, applyThemeToDocument } from './applyTheme.js'
import { resolveFontPair } from './fontPairs.js'
import { defaultBrandLogoUrl, BRAND_LOGO_HEADER, BRAND_LOGO_ON_DARK } from '../config/brandAssets.js'

describe('Ribbon preset', () => {
  it('is registered without changing the default theme', () => {
    expect(THEME_IDS).toContain('ribbon')
    expect(DEFAULT_THEME_ID).toBe('harbour')
    expect(getPreset('ribbon').tricolor).toBeFalsy()
  })

  it('resolves the logo palette in light mode', () => {
    const { vars } = resolveThemeVars({ themeId: 'ribbon', colorMode: 'light', fontPairId: 'interTight' })
    expect(vars['--lcm-sidebar']).toBe('#0b2b5b')
    expect(vars['--lcm-primary']).toBe('#1667d9')
    expect(vars['--lcm-danger']).toBe('#e1232b')
    expect(vars['--lcm-bg']).toBe('#f4f6fa')
    expect(vars['--lcm-font-sans']).toContain('Inter Tight')
  })

  it('ships a bundled Inter Tight font pair', () => {
    expect(resolveFontPair('interTight').selfHosted).toBe(true)
  })

  it('marks the sidebar tone for logo selection', () => {
    applyThemeToDocument({ themeId: 'ribbon', colorMode: 'light', fontPairId: 'interTight' })
    expect(document.documentElement.getAttribute('data-theme')).toBe('ribbon')
    expect(document.documentElement.getAttribute('data-sidebar-tone')).toBe('dark')
    applyThemeToDocument({ themeId: 'freightDesk', colorMode: 'light' })
    expect(document.documentElement.getAttribute('data-sidebar-tone')).toBe('light')
  })
})

describe('Logo v2 assets', () => {
  it('uses the vector logo and an on-dark variant', () => {
    expect(BRAND_LOGO_HEADER).toMatch(/\/v2\/svg\/ngensaas-logo-horizontal\.svg$/)
    expect(defaultBrandLogoUrl()).toBe(BRAND_LOGO_HEADER)
    expect(defaultBrandLogoUrl({ onDark: true })).toBe(BRAND_LOGO_ON_DARK)
  })
})
