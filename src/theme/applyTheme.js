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
} from './tokens.js'
import { DEFAULT_THEME_ID, getPreset, normalizeThemeId } from './presets/index.js'

export const COLOR_MODES = ['light', 'dark', 'system']
export const DEFAULT_COLOR_MODE = 'light'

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
  const densityOpt =
    DENSITY_OPTIONS.find((d) => d.value === normalizeDensity(density)) || DENSITY_OPTIONS[0]
  const motion = motionVars(animationSpeed, preset.motionMultiplier ?? 1)

  const sans = `${preset.fonts?.sans ? `${preset.fonts.sans}, ` : ''}${FALLBACK_SANS}`
  const mono = `${preset.fonts?.mono ? `${preset.fonts.mono}, ` : ''}${FALLBACK_MONO}`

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
  }
}

/* --------------------------------------------------------- font loading */

const loadedFontHrefs = new Set()

/** Preset webfonts load on demand so the default theme ships one font request. */
export function ensurePresetFonts(preset) {
  if (typeof document === 'undefined') return
  const query = preset?.fonts?.googleFonts
  if (!query) return
  const href = `https://fonts.googleapis.com/css2?${query}&display=swap`
  if (loadedFontHrefs.has(href)) return
  loadedFontHrefs.add(href)
  if (document.querySelector(`link[data-lcm-font][href="${href}"]`)) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  link.setAttribute('data-lcm-font', preset.id)
  document.head.appendChild(link)
}

/* ------------------------------------------------------------- DOM write */

let lastInputSignature = ''
let lastResolved = null

/**
 * Write theme state to `<html>`. Cheap input signature short-circuits before
 * `resolveThemeVars` so duplicate ThemeProvider/store writes are free.
 */
export function applyThemeToDocument(appearance) {
  if (typeof document === 'undefined') return null
  const themeId = appearance?.themeId
  const colorMode = appearance?.colorMode
  const density = appearance?.density
  const animationSpeed = appearance?.animationSpeed
  const prefersDark = appearance?.prefersDark
  const overrides = appearance?.overrides ?? null
  const inputSignature = `${themeId}|${colorMode}|${density}|${animationSpeed}|${prefersDark ? 1 : 0}|${JSON.stringify(overrides)}`
  if (inputSignature === lastInputSignature && lastResolved) return lastResolved

  const resolved = resolveThemeVars(appearance)
  lastInputSignature = inputSignature
  lastResolved = resolved
  const root = document.documentElement

  root.setAttribute('data-theme', resolved.preset.id)
  root.setAttribute('data-mode', resolved.mode)
  root.setAttribute('data-density', resolved.density)
  root.setAttribute('data-motion', resolved.animationSpeed)
  // Legacy typography hook (mono micro-cap labels in the FreightDesk family).
  root.setAttribute('data-chrome', resolved.preset.chromeFamily || 'vuestic')
  root.classList.toggle('dark', resolved.mode === 'dark')
  root.style.colorScheme = resolved.mode

  for (const [name, value] of Object.entries(resolved.vars)) {
    root.style.setProperty(name, value)
  }

  ensurePresetFonts(resolved.preset)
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
