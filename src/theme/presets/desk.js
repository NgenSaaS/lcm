/**
 * Desk (direction B) — keyboard-first inbox on a white paper ground. Navy rail,
 * navy ink, gold used as a highlighter (selected row, the one action) and as a
 * hard offset shadow on primary actions. Geist + Geist Mono. Three colours only.
 */
import { tricolorPreset, NAVY_SIDEBAR_ON_WHITE, NAVY_SIDEBAR_PINS } from './tricolor.js'

export const desk = tricolorPreset({
  id: 'desk',
  label: 'Desk',
  description: 'Keyboard-first inbox — white paper, navy rail, gold highlighter, Geist. Navy, gold, white.',
  fontPairId: 'geist',
  preferredMode: 'light',
  fonts: {
    sans: "'Geist Variable', 'Geist'",
    mono: "'Geist Mono Variable', 'Geist Mono'",
    googleFonts: '',
  },
  light: NAVY_SIDEBAR_ON_WHITE,
  pinsLight: NAVY_SIDEBAR_PINS,
})
