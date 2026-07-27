/**
 * Theme audit — verifies every preset/mode resolves and clears WCAG AA on the
 * text/surface pairs users read all day. Run with `node scripts/theme-audit.mjs`.
 */
import { THEME_PRESETS } from '../src/theme/presets/index.js'
import { resolveThemeVars } from '../src/theme/applyTheme.js'
import { contrastRatio } from '../src/theme/tokens.js'
import { PRIMARY_PALETTES } from '../src/theme/primaryPalettes.js'

const AA_BODY = 4.5
const AA_LARGE = 3

const PAIRS = [
  ['text', 'bg', AA_BODY],
  ['text', 'surface', AA_BODY],
  ['text', 'card', AA_BODY],
  ['textMuted', 'bg', AA_LARGE],
  ['textMuted', 'surface', AA_LARGE],
  ['link', 'surface', AA_BODY],
  ['primaryContrast', 'primary', AA_BODY],
  ['dangerContrast', 'danger', AA_BODY],
  ['sidebarText', 'sidebar', AA_BODY],
  ['sidebarTextMuted', 'sidebar', AA_LARGE],
  ['sidebarActiveText', 'sidebarActive', AA_LARGE],
  ['sidebarBrand', 'sidebar', AA_BODY],
  ['sidebarBrandAlt', 'sidebar', AA_BODY],
  ['headerText', 'header', AA_BODY],
  ['text', 'tableHeader', AA_BODY],
  ['text', 'tableHover', AA_BODY],
  // Badge / icon-button tones: same-hue ink on a soft fill.
  ['primaryInk', 'primarySoft', AA_BODY],
  ['successInk', 'successSoft', AA_BODY],
  ['warningInk', 'warningSoft', AA_BODY],
  ['dangerInk', 'dangerSoft', AA_BODY],
  ['accentInk', 'accentSoft', AA_BODY],
  ['infoInk', 'infoSoft', AA_BODY],
  ['text', 'secondarySoft', AA_BODY],
]

let failures = 0

for (const preset of THEME_PRESETS) {
  for (const mode of ['light', 'dark']) {
    const { tokens } = resolveThemeVars({ themeId: preset.id, colorMode: mode })
    const missing = Object.entries(tokens).filter(([, v]) => v === undefined || v === null)
    if (missing.length) {
      failures += 1
      console.log(`FAIL ${preset.id}/${mode}: missing ${missing.map(([k]) => k).join(', ')}`)
    }
    for (const [fg, bg, min] of PAIRS) {
      const ratio = contrastRatio(tokens[fg], tokens[bg])
      if (ratio < min) {
        failures += 1
        console.log(
          `FAIL ${preset.id}/${mode}: ${fg} on ${bg} = ${ratio.toFixed(2)}:1 (need ${min}) ` +
            `[${tokens[fg]} / ${tokens[bg]}]`,
        )
      }
    }
  }
}

// Brand palettes are applied as a `primary` + `link` override on any preset, so
// every combination must still clear AA for link text.
for (const preset of THEME_PRESETS) {
  for (const mode of ['light', 'dark']) {
    for (const palette of PRIMARY_PALETTES) {
      const { tokens } = resolveThemeVars({
        themeId: preset.id,
        colorMode: mode,
        overrides: { [mode]: { primary: palette[mode], link: palette[mode] } },
      })
      const ratio = contrastRatio(tokens.link, tokens.surface)
      if (ratio < AA_BODY) {
        failures += 1
        console.log(
          `FAIL ${preset.id}/${mode}: palette ${palette.id} link = ${ratio.toFixed(2)}:1 ` +
            `[${tokens.link} / ${tokens.surface}]`,
        )
      }
    }
  }
}

console.log(
  failures === 0
    ? `PASS — ${THEME_PRESETS.length} presets x 2 modes x ${PAIRS.length} pairs, ` +
        `plus ${PRIMARY_PALETTES.length} brand palettes`
    : `${failures} contrast/resolution failure(s)`,
)
process.exit(failures === 0 ? 0 : 1)
