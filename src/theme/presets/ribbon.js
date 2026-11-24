/**
 * Ribbon — built from the NgenSaaS logo: navy #0B2B5B, action blue #1667D9 and
 * signal red #E1232B on a cool white page. Navy sidebar, Inter Tight at thin
 * weights only (200–500), square corners (global zero-radius law). The logo's
 * red-and-blue ribbon appears as a 3px line under the header and as the split
 * bar on the active sidebar item. Red is kept for overdue, expiring and errors.
 * Chrome rules live in src/index.css under `html[data-theme='ribbon']`.
 */
export const RIBBON_NAVY = '#0b2b5b'
export const RIBBON_BLUE = '#1667d9'
export const RIBBON_RED = '#e1232b'

export const ribbon = {
  id: 'ribbon',
  label: 'Ribbon',
  description: 'Logo colours — navy sidebar, blue actions, red alerts. Inter Tight thin, square corners.',
  chromeFamily: 'ribbon',
  fontPairId: 'interTight',
  preferredMode: 'light',
  fonts: {
    sans: "'Inter Tight Variable', 'Inter Tight'",
    mono: "'Inter Tight Variable', 'Inter Tight'",
    googleFonts: '',
  },
  hoverIntensity: 0.8,
  shadowIntensity: 0.35,
  motionMultiplier: 1,
  light: {
    primary: RIBBON_BLUE,
    secondary: '#51627e',
    accent: RIBBON_BLUE,
    success: RIBBON_NAVY,
    warning: '#c11a21',
    danger: RIBBON_RED,
    info: RIBBON_BLUE,
    bg: '#f4f6fa',
    surface: '#ffffff',
    surfaceElevated: '#ffffff',
    card: '#ffffff',
    header: '#ffffff',
    sidebar: RIBBON_NAVY,
    sidebarHover: '#123769',
    sidebarActive: '#223f6b',
    sidebarActiveText: '#ffffff',
    sidebarText: '#c9d5ea',
    sidebarTextMuted: '#a9b8d3',
    sidebarBorder: '#1c3d70',
    border: '#d6dde8',
    borderStrong: '#b8c3d6',
    tableHeader: '#f4f6fa',
    tableStripe: '#fafbfd',
    tableHover: '#eef4fd',
    text: RIBBON_NAVY,
    textMuted: '#51627e',
    headerTextMuted: '#51627e',
    link: RIBBON_BLUE,
    icon: '#51627e',
  },
  dark: {
    primary: '#3d8bff',
    secondary: '#a9b8d3',
    accent: '#3d8bff',
    success: '#c9d5ea',
    warning: '#ff5a60',
    danger: '#ff5a60',
    info: '#3d8bff',
    bg: '#071d3e',
    surface: '#0b2b5b',
    surfaceElevated: '#0f3366',
    card: '#0b2b5b',
    header: '#0b2b5b',
    sidebar: '#051631',
    sidebarHover: '#0b2448',
    sidebarActive: '#132d55',
    sidebarActiveText: '#ffffff',
    sidebarText: '#c9d5ea',
    sidebarTextMuted: '#a9b8d3',
    sidebarBorder: '#163864',
    border: '#1e4378',
    borderStrong: '#2c5190',
    tableHeader: '#0f3366',
    tableStripe: '#0d2f5f',
    tableHover: '#123a72',
    text: '#f4f6fa',
    textMuted: '#a9b8d3',
    link: '#6aa6ff',
    icon: '#a9b8d3',
  },
  pins: {
    light: { sidebarBrand: '#ffffff', sidebarBrandAlt: '#ff5a60', canvasGlowPrimary: 'transparent', canvasGlowAccent: 'transparent' },
    dark: { sidebarBrand: '#ffffff', sidebarBrandAlt: '#ff5a60', canvasGlowPrimary: 'transparent', canvasGlowAccent: 'transparent' },
  },
}
