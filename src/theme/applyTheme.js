/**
 * Runtime bridge between appearance state and the DOM.
 *
 * A theme change is one style write on `<html>`: no React re-render, no CSS
 * rebuild, no component knowledge of which preset is active. Components only
 * ever read `var(--lcm-*)`.
 */
import {
  COLOR_TOKEN_KEYS,
  DEFAULT_ANIMATION_SPEED,
  DEFAULT_DENSITY,
  DENSITY_OPTIONS,
  SCALAR_TOKEN_KEYS,
  alphaColor,
  cssVarName,
  deriveTokens,
  motionVars,
  normalizeAnimationSpeed,
  normalizeDensity,
  normalizeHex,
  relativeLuminance,
} from './tokens.js'
import { DEFAULT_THEME_ID, getPreset, normalizeThemeId } from './presets/index.js'
import { DEFAULT_FONT_PAIR_ID, normalizeFontPairId, resolveFontPair } from './fontPairs.js'

export const COLOR_MODES = ['light', 'dark', 'system']
/** Dark = Harbour navy, the default look. */
export const DEFAULT_COLOR_MODE = 'dark'

export function normalizeColorMode(value) {
  return COLOR_MODES.includes(value) ? value : DEFAULT_COLOR_MODE
}

const FALLBACK_SANS =
  "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', 'Noto Sans', 'Liberation Sans', Arial, sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji', 'Segoe UI Symbol', 'Noto Color Emoji'"
const FALLBACK_MONO = "ui-monospace, 'Cascadia Code', 'Source Code Pro', Menlo, monospace"

/* ----------------------------------------------------------- system mode */

export function systemPrefersDark() {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

/** Subscribe to OS colour-scheme changes; returns an unsubscribe function. */
export function subscribeSystemColorScheme(handler) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {}
  const mq = window.matchMedia('(prefers-color-scheme: dark)')
  const onChange = (e) => handler(e.matches)
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}

/** `system` resolves against the OS; `light`/`dark` are explicit. */
export function resolveMode(colorMode, prefersDark = systemPrefersDark()) {
  const mode = normalizeColorMode(colorMode)
  if (mode === 'system') return prefersDark ? 'dark' : 'light'
  return mode
}

/* -------------------------------------------------------- var resolution */

/** Overrides are scoped per resolved mode so light and dark stay independent. */
function modeOverrides(overrides, mode) {
  const scoped = overrides?.[mode]
  return scoped && typeof scoped === 'object' ? scoped : {}
}

function sanitizeScalar(value, fallback) {
  const n = Number(value)
  return Number.isFinite(n) ? Math.max(0, Math.min(2, n)) : fallback
}

/**
 * Compose the full CSS variable map for an appearance state.
 * Precedence: preset defaults → mode palette → user overrides.
 */
export function resolveThemeVars({
  themeId = DEFAULT_THEME_ID,
  colorMode = DEFAULT_COLOR_MODE,
  density = DEFAULT_DENSITY,
  animationSpeed = DEFAULT_ANIMATION_SPEED,
  overrides = null,
  prefersDark,
  fontPairId = DEFAULT_FONT_PAIR_ID,
} = {}) {
  const preset = getPreset(themeId)
  const mode = resolveMode(colorMode, prefersDark ?? systemPrefersDark())
  const ov = modeOverrides(overrides, mode)

  const colors = { ...(preset[mode] || preset.light) }
  for (const key of COLOR_TOKEN_KEYS) {
    if (typeof ov[key] === 'string') colors[key] = normalizeHex(ov[key], colors[key])
  }

  const hoverIntensity = sanitizeScalar(ov.hoverIntensity, preset.hoverIntensity ?? 1)
  const shadowIntensity = sanitizeScalar(ov.shadowIntensity, preset.shadowIntensity ?? 1)

  const tokens = deriveTokens(colors, { mode, hoverIntensity, shadowIntensity })
  // Presets may pin derived tokens to exact palette values (Harbour keeps every
  // ink on navy/gold/white). User overrides for those keys still win.
  const pins = preset.pins?.[mode] || {}
  for (const [key, value] of Object.entries(pins)) {
    if (key in tokens && typeof ov[key] !== 'string') tokens[key] = value
  }
  const densityOpt =
    DENSITY_OPTIONS.find((d) => d.value === normalizeDensity(density)) || DENSITY_OPTIONS[0]
  const motion = motionVars(animationSpeed, preset.motionMultiplier ?? 1)

  // User font pair wins; preset fonts are fallback if catalog entry is incomplete.
  const pair = resolveFontPair(fontPairId)
  const sansFace = pair.sans || preset.fonts?.sans
  const monoFace = pair.mono || preset.fonts?.mono
  const sans = `${sansFace ? `${sansFace}, ` : ''}${FALLBACK_SANS}`
  const mono = `${monoFace ? `${monoFace}, ` : ''}${FALLBACK_MONO}`
  // Bundled pairs (theme/selfHostedFonts.js) never call Google Fonts.
  const googleFonts = pair.selfHosted ? '' : pair.googleFonts || preset.fonts?.googleFonts || ''

  const vars = {}
  for (const [key, value] of Object.entries({
    ...tokens,
    ...densityOpt.vars,
    ...motion,
    fontSans: sans,
    fontMono: mono,
    canvasGlowPrimary: alphaColor(tokens.primary, mode === 'dark' ? 0.09 : 0.055),
    canvasGlowAccent: alphaColor(tokens.accent, mode === 'dark' ? 0.07 : 0.04),
  })) {
    vars[cssVarName(key)] = value
  }

  // Pins for non-token vars (canvas glow) apply after the var map is built.
  for (const [key, value] of Object.entries(pins)) {
    if (typeof ov[key] !== 'string') vars[cssVarName(key)] = value
  }

  // Legacy `--color-va-*` aliases keep un-migrated components in sync while the
  // codebase moves to `--lcm-*`. Remove once no `--color-va-` reference remains.
  Object.assign(vars, {
    '--color-va-blue': tokens.primary,
    '--color-va-blue-hover': tokens.primaryHover,
    '--color-va-blue-soft': tokens.primarySoft,
    '--color-va-primary': tokens.primary,
    '--color-va-primary-hover': tokens.primaryHover,
    '--color-va-primary-soft': tokens.primarySoft,
    '--color-va-sidebar': tokens.sidebar,
    '--color-va-sidebar-border': tokens.sidebarBorder,
    '--color-va-sidebar-hover': tokens.sidebarHover,
    '--color-va-sidebar-active': tokens.sidebarActive,
    '--color-va-canvas': tokens.bg,
    '--color-va-canvas-dark': tokens.bg,
    '--color-va-brand-word-1': tokens.primary,
    '--color-va-brand-word-2': tokens.danger,
    '--font-sans': sans,
    '--font-chrome-mono': mono,
  })

  return {
    preset,
    mode,
    density: densityOpt.value,
    animationSpeed: normalizeAnimationSpeed(animationSpeed),
    tokens,
    vars,
    fontPairId: normalizeFontPairId(fontPairId),
    fontPair: pair,
    googleFonts,
  }
}

/* --------------------------------------------------------- font loading */

const loadedFontHrefs = new Set()
let fontPreconnectDone = false

function ensureFontPreconnect() {
  if (typeof document === 'undefined' || fontPreconnectDone) return
  fontPreconnectDone = true
  const origins = [
    ['https://fonts.googleapis.com', false],
    ['https://fonts.gstatic.com', true],
  ]
  for (const [href, crossOrigin] of origins) {
    if (document.querySelector(`link[data-lcm-font-preconnect][href="${href}"]`)) continue
    const link = document.createElement('link')
    link.rel = 'preconnect'
    link.href = href
    if (crossOrigin) link.crossOrigin = 'anonymous'
    link.setAttribute('data-lcm-font-preconnect', '1')
    document.head.appendChild(link)
  }
}

/**
 * Load a single Google Fonts CSS URL non-blocking (`display=swap`).
 * Dedupes by href so switching themes never re-downloads the same pair.
 */
export function ensureThemeFonts({ googleFonts, id } = {}) {
  if (typeof document === 'undefined') return
  const query = (googleFonts || '').trim()
  if (!query) return
  ensureFontPreconnect()
  const href = `https://fonts.googleapis.com/css2?${query}&display=swap`
  if (loadedFontHrefs.has(href)) return
  loadedFontHrefs.add(href)
  if (document.querySelector(`link[data-lcm-font][href="${href}"]`)) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  link.setAttribute('data-lcm-font', id || 'theme')
  document.head.appendChild(link)
}

/** @deprecated Prefer `ensureThemeFonts` with the resolved font pair. */
export function ensurePresetFonts(preset) {
  ensureThemeFonts({ googleFonts: preset?.fonts?.googleFonts, id: preset?.id })
}

/* ------------------------------------------------------------- DOM write */

let lastInputSignature = ''
let lastResolved = null

/**
 * Public marketing pages are designed for one fixed look — the light FreightDesk palette — and
 * must not inherit a visitor's or the workspace's app theme. (The tricolor presets, e.g. the
 * default Harbour, recolour every `bg-white` / `text-slate-*` on the page, which left marketing
 * text white on white.) While this is on, every `applyThemeToDocument` call — including the
 * app's own ThemeProvider writes — renders that look; turning it off re-applies the real theme.
 */
export const MARKETING_THEME = Object.freeze({ themeId: 'freightDesk', colorMode: 'light', overrides: null })
let marketingSurface = false
let lastRequested = null

/** @param {boolean} on */
export function setMarketingSurface(on) {
  if (marketingSurface === Boolean(on)) return
  marketingSurface = Boolean(on)
  if (lastRequested) applyThemeToDocument(lastRequested)
}

export function isMarketingSurface() {
  return marketingSurface
}

let marketingLayouts = 0

/** Called by MarketingLayout while mounted; returns the release function for its cleanup. */
export function retainMarketingSurface() {
  marketingLayouts += 1
  setMarketingSurface(true)
  return () => {
    marketingLayouts = Math.max(0, marketingLayouts - 1)
    if (marketingLayouts === 0) setMarketingSurface(false)
  }
}

/** After each navigation: marketing look only while a marketing layout is actually shown. */
export function settleMarketingSurface() {
  setMarketingSurface(marketingLayouts > 0)
}

/**
 * Write theme state to `<html>`. Cheap input signature short-circuits before
 * `resolveThemeVars` so duplicate ThemeProvider/store writes are free.
 */
export function applyThemeToDocument(requested) {
  if (typeof document === 'undefined') return null
  lastRequested = requested ?? {}
  const appearance = marketingSurface ? { ...lastRequested, ...MARKETING_THEME, prefersDark: false } : lastRequested
  const themeId = appearance?.themeId
  const colorMode = appearance?.colorMode
  const density = appearance?.density
  const animationSpeed = appearance?.animationSpeed
  const prefersDark = appearance?.prefersDark
  const overrides = appearance?.overrides ?? null
  const fontPairId = appearance?.fontPairId ?? DEFAULT_FONT_PAIR_ID
  const inputSignature = `${themeId}|${colorMode}|${density}|${animationSpeed}|${prefersDark ? 1 : 0}|${normalizeFontPairId(fontPairId)}|${JSON.stringify(overrides)}`
  if (inputSignature === lastInputSignature && lastResolved) return lastResolved

  const resolved = resolveThemeVars({
    themeId,
    colorMode,
    density,
    animationSpeed,
    overrides,
    prefersDark,
    fontPairId,
  })
  lastInputSignature = inputSignature
  lastResolved = resolved
  const root = document.documentElement

  root.setAttribute('data-theme', resolved.preset.id)
  root.setAttribute('data-mode', resolved.mode)
  root.setAttribute('data-density', resolved.density)
  root.setAttribute('data-motion', resolved.animationSpeed)
  root.setAttribute('data-font', resolved.fontPairId)
  // Legacy typography hook (mono micro-cap labels in the FreightDesk family).
  root.setAttribute('data-chrome', resolved.preset.chromeFamily || 'vuestic')
  // Navy / gold / white family: shared palette clamp + square-everything rules.
  if (resolved.preset.tricolor) root.setAttribute('data-tricolor', '')
  else root.removeAttribute('data-tricolor')
  // Logo variant hook: a dark sidebar panel needs the on-dark (white wordmark) logo.
  root.setAttribute('data-sidebar-tone', relativeLuminance(resolved.vars['--lcm-sidebar'] || '#ffffff') < 0.2 ? 'dark' : 'light')
  root.classList.toggle('dark', resolved.mode === 'dark')
  root.style.colorScheme = resolved.mode

  for (const [name, value] of Object.entries(resolved.vars)) {
    root.style.setProperty(name, value)
  }

  ensureThemeFonts({ googleFonts: resolved.googleFonts, id: resolved.fontPairId })
  return resolved
}

/* --------------------------------------------------------- FOUC bootstrap */

/**
 * Apply the persisted theme before React mounts. Reads the already-parsed
 * zustand `state` blob so `main.jsx` owns storage access.
 */
export function bootstrapThemeFromPersistedState(state) {
  const themeId = normalizeThemeId(state?.themeId ?? state?.chromeTheme)
  const colorMode = normalizeColorMode(
    state?.colorMode ?? (state?.uiTheme === 'dark' ? 'dark' : state?.uiTheme === 'light' ? 'light' : undefined),
  )
  return applyThemeToDocument({
    themeId,
    colorMode,
    density: normalizeDensity(state?.density),
    animationSpeed: normalizeAnimationSpeed(state?.animationSpeed),
    overrides: state?.themeOverrides ?? null,
    fontPairId: normalizeFontPairId(state?.fontPairId),
  })
}

const HEX_INPUT_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i

/** Only user overrides that map to a known token survive persistence/import. */
export function sanitizeOverrides(overrides) {
  if (!overrides || typeof overrides !== 'object') return {}
  const out = {}
  for (const mode of ['light', 'dark']) {
    const src = overrides[mode]
    if (!src || typeof src !== 'object') continue
    const clean = {}
    for (const key of COLOR_TOKEN_KEYS) {
      const raw = typeof src[key] === 'string' ? src[key].trim() : ''
      if (HEX_INPUT_RE.test(raw)) clean[key] = normalizeHex(raw)
    }
    for (const key of SCALAR_TOKEN_KEYS) {
      if (src[key] !== undefined && Number.isFinite(Number(src[key]))) {
        clean[key] = sanitizeScalar(src[key], 1)
      }
    }
    if (Object.keys(clean).length > 0) out[mode] = clean
  }
  return out
}
