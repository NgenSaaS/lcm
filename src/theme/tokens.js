/**
 * LCM theme engine — token contract.
 *
 * Themes may only change colour, elevation, typeface family and motion timing.
 * Spacing scale, component dimensions, grid, type scale and border radius are
 * fixed by the design system and are never part of a preset or an override.
 *
 * Every token below is emitted as a CSS custom property `--lcm-<kebab-case>`
 * on `<html>`, so a theme swap is a single style write with no re-render.
 */

/* ------------------------------------------------------------------ colours */

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i

/** Coerce user input to a 6-digit `#rrggbb`, falling back when unparseable. */
export function normalizeHex(value, fallback = '#000000') {
  if (typeof value !== 'string') return fallback
  const raw = value.trim()
  if (!HEX_RE.test(raw)) return fallback
  if (raw.length === 4) {
    const [, r, g, b] = raw
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase()
  }
  return raw.toLowerCase()
}

export function hexToRgb(hex) {
  const h = normalizeHex(hex)
  return {
    r: parseInt(h.slice(1, 3), 16),
    g: parseInt(h.slice(3, 5), 16),
    b: parseInt(h.slice(5, 7), 16),
  }
}

const clamp255 = (n) => Math.max(0, Math.min(255, Math.round(n)))

export function rgbToHex({ r, g, b }) {
  const hx = (n) => clamp255(n).toString(16).padStart(2, '0')
  return `#${hx(r)}${hx(g)}${hx(b)}`
}

/** Linear blend of two hexes; `t` 0 → a, 1 → b. */
export function mixHex(a, b, t) {
  const x = hexToRgb(a)
  const y = hexToRgb(b)
  const k = Math.max(0, Math.min(1, t))
  return rgbToHex({
    r: x.r + (y.r - x.r) * k,
    g: x.g + (y.g - x.g) * k,
    b: x.b + (y.b - x.b) * k,
  })
}

export const lighten = (hex, amount) => mixHex(hex, '#ffffff', amount)
export const darken = (hex, amount) => mixHex(hex, '#000000', amount)

/** `rgb(r g b / a)` string — used for shadows and translucent overlays. */
export function alphaColor(hex, alpha) {
  const { r, g, b } = hexToRgb(hex)
  const a = Math.max(0, Math.min(1, alpha))
  return `rgb(${r} ${g} ${b} / ${Number(a.toFixed(3))})`
}

/** WCAG relative luminance. */
export function relativeLuminance(hex) {
  const { r, g, b } = hexToRgb(hex)
  const ch = (v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)
}

/** WCAG contrast ratio between two hexes (1 → identical, 21 → black on white). */
export function contrastRatio(a, b) {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  const [hi, lo] = la > lb ? [la, lb] : [lb, la]
  return (hi + 0.05) / (lo + 0.05)
}

/** Pick black or white ink for a filled surface, whichever passes AA better. */
export function readableInkOn(hex) {
  return contrastRatio(hex, '#ffffff') >= contrastRatio(hex, '#0f172a') ? '#ffffff' : '#0f172a'
}

/** True when text/background pair clears WCAG AA for body copy. */
export function meetsAA(foreground, background) {
  return contrastRatio(foreground, background) >= 4.5
}

/**
 * Nudge `foreground` towards white or black — whichever direction the
 * background allows — until it clears `min`. Lets brand ink stay recognisably
 * branded on panels the preset may have made much darker or lighter.
 */
export function ensureContrast(foreground, background, min = 4.5) {
  if (contrastRatio(foreground, background) >= min) return foreground
  const towardsLight = relativeLuminance(background) < 0.5
  for (let step = 1; step <= 20; step += 1) {
    const candidate = towardsLight
      ? lighten(foreground, step * 0.05)
      : darken(foreground, step * 0.05)
    if (contrastRatio(candidate, background) >= min) return candidate
  }
  return towardsLight ? '#ffffff' : '#0f172a'
}

/* ------------------------------------------------------- token descriptors */

/** @typedef {'color'} TokenKind */

/**
 * Overridable colour tokens, grouped the way the Theme Manager renders them.
 * `key` is the preset/override field; the CSS variable is derived from it.
 */
export const TOKEN_GROUPS = [
  {
    id: 'brand',
    label: 'Brand',
    hint: 'Primary drives buttons, links, focus rings and active nav.',
    tokens: [
      { key: 'primary', label: 'Primary' },
      { key: 'secondary', label: 'Secondary' },
      { key: 'accent', label: 'Accent' },
    ],
  },
  {
    id: 'feedback',
    label: 'Feedback',
    hint: 'Status colours for badges, toasts and validation.',
    tokens: [
      { key: 'success', label: 'Success' },
      { key: 'warning', label: 'Warning' },
      { key: 'danger', label: 'Error' },
      { key: 'info', label: 'Info' },
    ],
  },
  {
    id: 'shell',
    label: 'Shell',
    hint: 'Application chrome: canvas, sidebar, header, cards.',
    tokens: [
      { key: 'bg', label: 'Canvas' },
      { key: 'surface', label: 'Surface' },
      { key: 'surfaceElevated', label: 'Surface elevated' },
      { key: 'card', label: 'Card background' },
      { key: 'header', label: 'Header' },
      { key: 'sidebar', label: 'Sidebar' },
      { key: 'sidebarHover', label: 'Sidebar hover' },
      { key: 'sidebarActive', label: 'Sidebar active' },
      { key: 'sidebarBorder', label: 'Sidebar border' },
      { key: 'border', label: 'Border' },
    ],
  },
  {
    id: 'data',
    label: 'Data',
    hint: 'Table chrome for long operational sessions.',
    tokens: [
      { key: 'tableHeader', label: 'Table header' },
      { key: 'tableHover', label: 'Table row hover' },
    ],
  },
  {
    id: 'type',
    label: 'Type & icons',
    hint: 'Text hierarchy, link and icon ink.',
    tokens: [
      { key: 'text', label: 'Text primary' },
      { key: 'textMuted', label: 'Text secondary' },
      { key: 'link', label: 'Link' },
      { key: 'icon', label: 'Icon' },
    ],
  },
]

/** Flat list of every overridable colour key, in group order. */
export const COLOR_TOKEN_KEYS = TOKEN_GROUPS.flatMap((g) => g.tokens.map((t) => t.key))

const COLOR_TOKEN_LABELS = Object.fromEntries(
  TOKEN_GROUPS.flatMap((g) => g.tokens.map((t) => [t.key, t.label])),
)

export const tokenLabel = (key) => COLOR_TOKEN_LABELS[key] || key

/** Numeric feel controls, override-able alongside colours. */
export const SCALAR_TOKENS = [
  {
    key: 'hoverIntensity',
    label: 'Hover intensity',
    min: 0.4,
    max: 1.6,
    step: 0.1,
    default: 1,
  },
  {
    key: 'shadowIntensity',
    label: 'Shadow intensity',
    min: 0,
    max: 1.6,
    step: 0.1,
    default: 1,
  },
]

export const SCALAR_TOKEN_KEYS = SCALAR_TOKENS.map((t) => t.key)

const camelToKebab = (s) => s.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)

/** `primaryHover` → `--lcm-primary-hover`. */
export const cssVarName = (key) => `--lcm-${camelToKebab(key)}`

/* --------------------------------------------------------------- density */

/**
 * Density only rescales control height, table row height and gap. It never
 * touches the spacing scale or the type scale, so layouts stay identical.
 */
export const DENSITY_OPTIONS = [
  {
    value: 'comfortable',
    label: 'Comfortable',
    shortLabel: 'Roomy',
    description: 'Roomy controls — best for occasional use and demos.',
    vars: {
      densityControlH: '2.5rem',
      densityRowH: '3rem',
      densityGap: '0.75rem',
      densityPadX: '0.875rem',
      densityPadY: '0.625rem',
      densityCellPadY: '0.75rem',
    },
  },
  {
    value: 'compact',
    label: 'Compact',
    shortLabel: 'Compact',
    description: 'Balanced default for full-day operational work.',
    vars: {
      densityControlH: '2.25rem',
      densityRowH: '2.5rem',
      densityGap: '0.625rem',
      densityPadX: '0.75rem',
      densityPadY: '0.5rem',
      densityCellPadY: '0.5rem',
    },
  },
  {
    value: 'dense',
    label: 'Dense',
    shortLabel: 'Dense',
    description: 'Maximum rows per screen for large data reviews.',
    vars: {
      densityControlH: '2rem',
      densityRowH: '2.125rem',
      densityGap: '0.5rem',
      densityPadX: '0.625rem',
      densityPadY: '0.3125rem',
      densityCellPadY: '0.375rem',
    },
  },
]

export const DENSITY_VALUES = DENSITY_OPTIONS.map((o) => o.value)
export const DEFAULT_DENSITY = 'comfortable'

export function normalizeDensity(value) {
  return DENSITY_VALUES.includes(value) ? value : DEFAULT_DENSITY
}

/* ---------------------------------------------------------------- motion */

/** Base easings/durations; presets and speed only scale the durations. */
const MOTION_BASE_MS = { fast: 150, medium: 220, slow: 300 }

export const ANIMATION_SPEED_OPTIONS = [
  { value: 'fast', label: 'Fast', scale: 0.7, description: 'Snappy — minimal perceived latency.' },
  { value: 'normal', label: 'Normal', scale: 1, description: 'Design-system default.' },
  { value: 'slow', label: 'Slow', scale: 1.35, description: 'Softer, more deliberate motion.' },
]

export const ANIMATION_SPEED_VALUES = ANIMATION_SPEED_OPTIONS.map((o) => o.value)
export const DEFAULT_ANIMATION_SPEED = 'normal'

export function normalizeAnimationSpeed(value) {
  return ANIMATION_SPEED_VALUES.includes(value) ? value : DEFAULT_ANIMATION_SPEED
}

/** Motion CSS vars for a speed setting, clamped to the 150–300ms house rule. */
export function motionVars(speed, multiplier = 1) {
  const opt =
    ANIMATION_SPEED_OPTIONS.find((o) => o.value === normalizeAnimationSpeed(speed)) ||
    ANIMATION_SPEED_OPTIONS[1]
  const scale = opt.scale * (Number.isFinite(multiplier) ? multiplier : 1)
  const ms = (base) => `${Math.round(Math.max(90, Math.min(420, base * scale)))}ms`
  return {
    motionFast: ms(MOTION_BASE_MS.fast),
    motionMedium: ms(MOTION_BASE_MS.medium),
    motionSlow: ms(MOTION_BASE_MS.slow),
    motionEase: 'cubic-bezier(0.16, 1, 0.3, 1)',
    motionScale: String(Number(scale.toFixed(3))),
  }
}

/** Millisecond numbers for JS-driven motion (Framer Motion transitions). */
export function motionDurations(speed, multiplier = 1) {
  const vars = motionVars(speed, multiplier)
  const num = (v) => Number.parseInt(v, 10) / 1000
  return {
    fast: num(vars.motionFast),
    medium: num(vars.motionMedium),
    slow: num(vars.motionSlow),
    ease: [0.16, 1, 0.3, 1],
  }
}

/* ------------------------------------------------------------- derivation */

/**
 * Expand a preset colour map into the full emitted variable set: hover/soft
 * ramps, readable ink for filled surfaces, focus ring and elevation shadows.
 */
export function deriveTokens(colors, { mode, hoverIntensity = 1, shadowIntensity = 1 } = {}) {
  const isDark = mode === 'dark'
  const c = (key, fallback) => normalizeHex(colors?.[key], fallback)

  const primary = c('primary', '#2563eb')
  const secondary = c('secondary', '#475569')
  const accent = c('accent', primary)
  const success = c('success', '#16a34a')
  const warning = c('warning', '#d97706')
  const danger = c('danger', '#dc2626')
  const info = c('info', '#0284c7')
  const bg = c('bg', isDark ? '#0f1117' : '#eef1f6')
  const surface = c('surface', isDark ? '#161922' : '#ffffff')
  const text = c('text', isDark ? '#e6e9f0' : '#0f172a')
  const sidebar = c('sidebar', isDark ? darken(surface, 0.15) : surface)
  const header = c('header', surface)

  // Hover shifts stay on the same hue; intensity only scales the step size.
  const step = 0.12 * Math.max(0.2, hoverIntensity)
  const shift = (hex) => (isDark ? lighten(hex, step * 0.85) : darken(hex, step))
  const softMix = isDark ? 0.82 : 0.9
  const soft = (hex) => mixHex(hex, surface, softMix)

  // Soft-filled chips (badges, icon buttons) tint the surface with their own
  // hue, which can leave same-hue text below AA. `*Ink` is the darkened /
  // brightened variant guaranteed readable on that specific tint.
  const ink = (hex) => ensureContrast(hex, soft(hex))

  const shadowAlpha = (base) => Math.max(0, base * Math.max(0, shadowIntensity))
  const shadowInk = isDark ? '#000000' : '#0f172a'

  // Presets may run a dark sidebar in light mode, so panel ink is derived from
  // the panel itself rather than inherited from body text.
  const panelInk = (panel, mutedKey, textKey) => {
    const ink = c(textKey, readableInkOn(panel) === '#ffffff' ? '#f8fafc' : text)
    return { ink, muted: c(mutedKey, mixHex(ink, panel, 0.42)) }
  }
  const sidebarInk = panelInk(sidebar, 'sidebarTextMuted', 'sidebarText')
  const headerInk = panelInk(header, 'headerTextMuted', 'headerText')
  const sidebarActive = c('sidebarActive', mixHex(sidebar, primary, isDark ? 0.24 : 0.14))

  return {
    primary,
    primaryHover: shift(primary),
    primarySoft: soft(primary),
    primaryContrast: readableInkOn(primary),
    primaryInk: ink(primary),
    secondary,
    secondaryHover: shift(secondary),
    secondarySoft: soft(secondary),
    secondaryContrast: readableInkOn(secondary),
    accent,
    accentHover: shift(accent),
    accentSoft: soft(accent),
    accentContrast: readableInkOn(accent),
    accentInk: ink(accent),

    success,
    successSoft: soft(success),
    successContrast: readableInkOn(success),
    successInk: ink(success),
    warning,
    warningSoft: soft(warning),
    warningContrast: readableInkOn(warning),
    warningInk: ink(warning),
    danger,
    dangerHover: shift(danger),
    dangerSoft: soft(danger),
    dangerContrast: readableInkOn(danger),
    dangerInk: ink(danger),
    info,
    infoSoft: soft(info),
    infoContrast: readableInkOn(info),
    infoInk: ink(info),

    bg,
    surface,
    surfaceElevated: c('surfaceElevated', isDark ? lighten(surface, 0.05) : surface),
    card: c('card', surface),
    header,
    headerText: headerInk.ink,
    headerTextMuted: headerInk.muted,
    sidebar,
    sidebarHover: c('sidebarHover', mixHex(sidebar, readableInkOn(sidebar), 0.07 * Math.max(0.3, hoverIntensity))),
    sidebarActive,
    sidebarActiveText: c('sidebarActiveText', ensureContrast(primary, sidebarActive)),
    sidebarText: sidebarInk.ink,
    sidebarTextMuted: sidebarInk.muted,
    sidebarBorder: c('sidebarBorder', mixHex(sidebar, readableInkOn(sidebar), 0.12)),
    /** Brand ink for wordmarks/headings sitting on the sidebar panel. */
    sidebarBrand: ensureContrast(primary, sidebar),
    sidebarBrandAlt: ensureContrast(danger, sidebar),
    border: c('border', isDark ? '#262b38' : '#e2e8f0'),
    borderStrong: c('borderStrong', isDark ? '#39404f' : '#cbd5e1'),

    tableHeader: c('tableHeader', isDark ? lighten(surface, 0.05) : mixHex(bg, '#ffffff', 0.5)),
    tableHover: c('tableHover', soft(primary)),
    tableStripe: c('tableStripe', isDark ? lighten(surface, 0.02) : mixHex(surface, bg, 0.4)),

    text,
    textMuted: c('textMuted', isDark ? '#93a0b8' : '#5a677d'),
    textInverse: readableInkOn(text) === '#ffffff' ? '#ffffff' : '#f8fafc',
    link: c('link', primary),
    icon: c('icon', isDark ? '#93a0b8' : '#5a677d'),

    focusRing: alphaColor(primary, 0.35),
    overlay: alphaColor(isDark ? '#01040c' : '#0f172a', isDark ? 0.62 : 0.55),
    /** Lighter veil for transient blocking states (request loader). */
    scrim: alphaColor(isDark ? '#01040c' : '#0f172a', isDark ? 0.45 : 0.2),
    ring: alphaColor(primary, 0.2),

    shadowSm: `0 1px 2px ${alphaColor(shadowInk, shadowAlpha(isDark ? 0.5 : 0.07))}`,
    shadowMd: `0 4px 12px ${alphaColor(shadowInk, shadowAlpha(isDark ? 0.55 : 0.09))}`,
    shadowLg: `0 18px 40px ${alphaColor(shadowInk, shadowAlpha(isDark ? 0.62 : 0.14))}`,

    hoverIntensity: String(hoverIntensity),
    shadowIntensity: String(shadowIntensity),
  }
}
