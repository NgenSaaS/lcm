/**
 * Lanes (direction A) — the network as a transit map. Navy chart room, white lines,
 * the sidebar drawn as a metro line with square stations, IBM Plex Sans + Mono for
 * port and container codes, heavy 4px rules. Three colours only, square corners.
 */
import { tricolorPreset } from './tricolor.js'

export const lanes = tricolorPreset({
  id: 'lanes',
  label: 'Lanes',
  description: 'Transit-map chart room — metro-line navigation, square stations, IBM Plex. Navy, gold, white.',
  fontPairId: 'ibmPlex',
  preferredMode: 'dark',
  fonts: {
    sans: "'IBM Plex Sans'",
    mono: "'IBM Plex Mono'",
    googleFonts: '',
  },
})
