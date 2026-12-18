/**
 * Manifest (direction C) — freight paperwork. Double-ruled sheets, a bill-of-lading
 * header band, statuses as rubber stamps, a gold index tab for the active section,
 * Archivo (heavy, condensed) + Space Mono. Three colours only, cut — never rounded —
 * corners.
 */
import { tricolorPreset, NAVY_HEADER_ON_WHITE } from './tricolor.js'

export const manifest = tricolorPreset({
  id: 'manifest',
  label: 'Manifest',
  description: 'Freight paperwork — double-ruled sheets, stamps, gold index tabs, Archivo + Space Mono. Navy, gold, white.',
  fontPairId: 'archivo',
  preferredMode: 'dark',
  fonts: {
    sans: "'Archivo Variable', 'Archivo'",
    mono: "'Space Mono'",
    googleFonts: '',
  },
  light: NAVY_HEADER_ON_WHITE,
})
