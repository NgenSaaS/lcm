// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import {
  applyThemeToDocument,
  isMarketingSurface,
  retainMarketingSurface,
  setMarketingSurface,
  settleMarketingSurface,
} from './applyTheme'

const root = () => document.documentElement
const appTheme = { themeId: 'harbour', colorMode: 'dark' }

afterEach(() => setMarketingSurface(false))

describe('marketing surface', () => {
  it('renders the light marketing look whatever app theme is requested, and restores it after', () => {
    applyThemeToDocument(appTheme)
    expect(root().getAttribute('data-theme')).toBe('harbour')
    expect(root().hasAttribute('data-tricolor')).toBe(true)

    setMarketingSurface(true)
    expect(root().getAttribute('data-theme')).toBe('freightDesk')
    expect(root().getAttribute('data-mode')).toBe('light')
    expect(root().hasAttribute('data-tricolor')).toBe(false)
    expect(root().classList.contains('dark')).toBe(false)

    // The app's own ThemeProvider writes cannot bring the app theme back while it is on.
    applyThemeToDocument({ ...appTheme, density: 'compact' })
    expect(root().getAttribute('data-theme')).toBe('freightDesk')

    setMarketingSurface(false)
    expect(root().getAttribute('data-theme')).toBe('harbour')
    expect(root().getAttribute('data-mode')).toBe('dark')
    expect(root().hasAttribute('data-tricolor')).toBe(true)
  })

  it('stays on only while a marketing layout is mounted', () => {
    applyThemeToDocument(appTheme)
    setMarketingSurface(true) // set before first paint for "/"
    settleMarketingSurface() // "/" redirected a signed-in user: no layout mounted
    expect(isMarketingSurface()).toBe(false)
    expect(root().getAttribute('data-theme')).toBe('harbour')

    const release = retainMarketingSurface()
    settleMarketingSurface()
    expect(isMarketingSurface()).toBe(true)
    release()
    expect(isMarketingSurface()).toBe(false)
  })
})
