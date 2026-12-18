/**
 * Harbour — the product default. Three colours only: navy #0A1F44, classic gold
 * #D4AF37 and white. Dark mode is the navy theme (default); light mode is the
 * white theme. Open Sans Light, square corners (global zero-radius law), flat
 * surfaces separated by 1px lines, and gold reserved for the next action.
 * Palette and pinned inks come from the shared three-colour factory.
 */
import { tricolorPreset, WHITE } from './tricolor.js'

export const harbour = tricolorPreset({
  id: 'harbour',
  label: 'Harbour',
  description: 'Navy, classic gold and white — departures-board look, Open Sans Light, square corners.',
  fontPairId: 'openSans',
  fonts: {
    sans: "'Open Sans Variable', 'Open Sans'",
    mono: "'Open Sans Variable', 'Open Sans'",
    googleFonts: '',
  },
  // Gold marks one thing in the sidebar: the active item's bar. Name, section labels and
  // the active item's text stay white on navy.
  dark: { sidebarActiveText: WHITE },
  pinsDark: { sidebarBrand: WHITE, sidebarBrandAlt: WHITE },
})
