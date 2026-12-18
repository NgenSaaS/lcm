/**
 * Named brand palettes for the Theme Manager. Selecting one writes only the
 * `primary` (and matching `link`) override — hover, soft, contrast and focus
 * ring are re-derived, so the whole chrome follows automatically.
 *
 * `light` / `dark` differ because a saturated mid-tone that reads well on white
 * loses contrast on a dark canvas; the dark variant is nudged brighter.
 */
export const PRIMARY_PALETTES = [
  { id: 'blue', label: 'Blue', light: '#2563eb', dark: '#63a0ff' },
  { id: 'azure', label: 'Azure', light: '#0369a1', dark: '#38aee8' },
  { id: 'cyan', label: 'Cyan', light: '#0e7490', dark: '#3ec6da' },
  { id: 'teal', label: 'Teal', light: '#0f766e', dark: '#2dd4bf' },
  { id: 'emerald', label: 'Emerald', light: '#047857', dark: '#34d399' },
  { id: 'lime', label: 'Lime', light: '#4d7c0f', dark: '#a3e635' },
  { id: 'amber', label: 'Amber', light: '#b45309', dark: '#f59e0b' },
  { id: 'orange', label: 'Orange', light: '#c2410c', dark: '#fb923c' },
  { id: 'red', label: 'Red', light: '#dc2626', dark: '#fb7a7a' },
  { id: 'rose', label: 'Rose', light: '#e11d48', dark: '#fb7f9a' },
  { id: 'pink', label: 'Pink', light: '#db2777', dark: '#f490c2' },
  { id: 'fuchsia', label: 'Fuchsia', light: '#a21caf', dark: '#e879f9' },
  { id: 'purple', label: 'Purple', light: '#7c3aed', dark: '#a78bfa' },
  { id: 'indigo', label: 'Indigo', light: '#4f46e5', dark: '#818cf8' },
  { id: 'slate', label: 'Graphite', light: '#334155', dark: '#94a3b8' },
]

export const PRIMARY_PALETTE_IDS = PRIMARY_PALETTES.map((p) => p.id)

export function getPrimaryPalette(id) {
  return PRIMARY_PALETTES.find((p) => p.id === id) || null
}

/** Palette hex for a resolved mode. */
export function primaryPaletteColor(id, mode) {
  const p = getPrimaryPalette(id)
  if (!p) return null
  return mode === 'dark' ? p.dark : p.light
}

/** Reverse lookup so the Theme Manager can highlight the active swatch. */
export function matchPrimaryPalette(hex, mode) {
  if (typeof hex !== 'string') return null
  const target = hex.toLowerCase()
  const found = PRIMARY_PALETTES.find(
    (p) => (mode === 'dark' ? p.dark : p.light).toLowerCase() === target,
  )
  return found ? found.id : null
}
