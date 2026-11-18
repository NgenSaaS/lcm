/**
 * Three-colour presets (Harbour, Lanes, Desk, Manifest): navy #0A1F44, classic gold
 * #D4AF37 and white only, square corners. They share one palette and one set of
 * pinned inks; they differ in chrome (`chromeFamily` → `data-chrome` CSS), fonts and
 * which surfaces are inverted (e.g. Desk's navy rail on white, Manifest's navy
 * bill-of-lading header on white paper).
 *
 * `pins` fix derived tokens that the generic derivation would otherwise push to
 * off-palette inks. In light mode gold is never used as text (gold on white ≈ 2.1:1).
 */
export const NAVY = '#0a1f44'
export const GOLD = '#d4af37'
export const WHITE = '#ffffff'

const DARK = {
  primary: GOLD, secondary: WHITE, accent: GOLD,
  success: WHITE, warning: GOLD, danger: GOLD, info: WHITE,
  bg: NAVY, surface: NAVY, surfaceElevated: NAVY, card: NAVY, header: NAVY,
  sidebar: NAVY, sidebarHover: NAVY, sidebarActive: NAVY, sidebarActiveText: GOLD,
  sidebarText: WHITE, sidebarTextMuted: WHITE, sidebarBorder: WHITE,
  headerText: WHITE, headerTextMuted: WHITE,
  border: WHITE, borderStrong: WHITE, tableHeader: NAVY, tableStripe: NAVY,
  text: WHITE, textMuted: WHITE, link: GOLD, icon: WHITE,
}

const LIGHT = {
  primary: GOLD, secondary: NAVY, accent: GOLD,
  success: NAVY, warning: GOLD, danger: NAVY, info: NAVY,
  bg: WHITE, surface: WHITE, surfaceElevated: WHITE, card: WHITE, header: WHITE,
  sidebar: WHITE, sidebarHover: WHITE, sidebarActive: GOLD, sidebarActiveText: NAVY,
  sidebarText: NAVY, sidebarTextMuted: NAVY, sidebarBorder: NAVY,
  headerText: NAVY, headerTextMuted: NAVY,
  border: NAVY, borderStrong: NAVY, tableHeader: WHITE, tableStripe: WHITE,
  text: NAVY, textMuted: NAVY, link: NAVY, icon: NAVY,
}

const PINS_DARK = {
  primaryContrast: NAVY, primaryInk: GOLD, secondaryContrast: NAVY,
  accentContrast: NAVY, accentInk: GOLD, successContrast: NAVY, successInk: WHITE,
  warningContrast: NAVY, warningInk: GOLD, dangerContrast: NAVY, dangerInk: GOLD,
  infoContrast: NAVY, infoInk: WHITE, textInverse: NAVY, sidebarBrand: GOLD, sidebarBrandAlt: GOLD,
  overlay: 'rgba(10, 31, 68, 0.78)', scrim: 'rgba(10, 31, 68, 0.5)',
  canvasGlowPrimary: 'transparent', canvasGlowAccent: 'transparent',
}

const PINS_LIGHT = {
  primaryContrast: NAVY, primaryInk: NAVY, secondaryContrast: WHITE,
  accentContrast: NAVY, accentInk: NAVY, successContrast: WHITE, successInk: NAVY,
  warningContrast: NAVY, warningInk: NAVY, dangerContrast: WHITE, dangerInk: NAVY,
  infoContrast: WHITE, infoInk: NAVY, textInverse: WHITE, sidebarBrand: NAVY, sidebarBrandAlt: NAVY,
  focusRing: 'rgba(10, 31, 68, 0.35)', ring: 'rgba(10, 31, 68, 0.2)',
  overlay: 'rgba(10, 31, 68, 0.55)', scrim: 'rgba(10, 31, 68, 0.2)',
  canvasGlowPrimary: 'transparent', canvasGlowAccent: 'transparent',
}

/** Navy sidebar on a white page (Desk rail, Manifest-style inverted chrome). */
export const NAVY_SIDEBAR_ON_WHITE = {
  sidebar: NAVY, sidebarHover: NAVY, sidebarActive: GOLD, sidebarActiveText: NAVY,
  sidebarText: WHITE, sidebarTextMuted: WHITE, sidebarBorder: NAVY,
}
export const NAVY_SIDEBAR_PINS = { sidebarBrand: GOLD, sidebarBrandAlt: GOLD }

/** Navy header band on a white page. */
export const NAVY_HEADER_ON_WHITE = { header: NAVY, headerText: WHITE, headerTextMuted: WHITE }

/**
 * Build a three-colour preset.
 * @param {object} o
 * @param {string} o.id
 * @param {string} o.label
 * @param {string} o.description
 * @param {string} o.fontPairId   font pair applied when the preset is chosen
 * @param {{sans:string,mono:string,googleFonts:string}} o.fonts
 * @param {'light'|'dark'} [o.preferredMode] colour mode applied when the preset is chosen
 * @param {object} [o.light] / [o.dark]  token overrides per mode
 * @param {object} [o.pinsLight] / [o.pinsDark]
 */
export function tricolorPreset(o) {
  return {
    id: o.id,
    label: o.label,
    description: o.description,
    chromeFamily: o.id,
    tricolor: true,
    fontPairId: o.fontPairId,
    preferredMode: o.preferredMode,
    fonts: o.fonts,
    hoverIntensity: 0.8,
    shadowIntensity: 0,
    motionMultiplier: 1,
    dark: { ...DARK, ...(o.dark || {}) },
    light: { ...LIGHT, ...(o.light || {}) },
    pins: {
      dark: { ...PINS_DARK, ...(o.pinsDark || {}) },
      light: { ...PINS_LIGHT, ...(o.pinsLight || {}) },
    },
  }
}
