/**
 * Theme preset registry.
 *
 * A preset is `{ id, label, description, chromeFamily, fonts, hoverIntensity,
 * shadowIntensity, motionMultiplier, light, dark }` where `light` / `dark` are
 * partial colour maps keyed by the token contract in `../tokens.js`. Anything a
 * preset omits is derived, so adding a theme means shipping ~20 colours.
 */
// Explicit extensions keep this module runnable under plain node, which the
// theme contrast audit (scripts/theme-audit.mjs) relies on.
import { harbour } from './harbour.js'
import { ribbon } from './ribbon.js'
import { lanes } from './lanes.js'
import { desk } from './desk.js'
import { manifest } from './manifest.js'
import { freightDesk } from './freightDesk.js'
import { freightOps } from './freightOps.js'
import { metronic } from './metronic.js'
import { tailAdmin } from './tailAdmin.js'
import { apex } from './apex.js'
import { vuexy } from './vuexy.js'
import { phoenix } from './phoenix.js'

export const THEME_PRESETS = [harbour, ribbon, lanes, desk, manifest, freightDesk, freightOps, metronic, tailAdmin, apex, vuexy, phoenix]

/** Harbour (navy) is the product default since 17 Nov 2026; its light mode is the white theme. */
export const DEFAULT_THEME_ID = harbour.id

export const THEME_PRESET_MAP = Object.fromEntries(THEME_PRESETS.map((p) => [p.id, p]))

export const THEME_IDS = THEME_PRESETS.map((p) => p.id)

/** Legacy `chromeTheme` values map onto presets so existing users keep their look. */
const LEGACY_THEME_ALIASES = {
  freightdesk: 'freightDesk',
  vuestic: 'tailAdmin',
  tailadmin: 'tailAdmin',
}

export function normalizeThemeId(value) {
  if (typeof value !== 'string') return DEFAULT_THEME_ID
  if (THEME_PRESET_MAP[value]) return value
  return LEGACY_THEME_ALIASES[value.toLowerCase()] || DEFAULT_THEME_ID
}

export function getPreset(themeId) {
  return THEME_PRESET_MAP[normalizeThemeId(themeId)]
}

/** True for the navy / gold / white family (Harbour, Lanes, Desk, Manifest). */
export function isTricolorTheme(themeId) {
  return Boolean(getPreset(themeId)?.tricolor)
}

/** Font pair a preset brings with it (falls back to the caller's default). */
export function presetFontPairId(themeId, fallback) {
  return getPreset(themeId)?.fontPairId || fallback
}
