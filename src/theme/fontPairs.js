/**
 * Selectable Google Font pairs for Theme Manager.
 *
 * Default is IBM Plex (FreightDesk / freight_app.html). Only the active pair's
 * stylesheet is loaded at runtime via `ensureThemeFonts` (`display=swap`).
 */

export const DEFAULT_FONT_PAIR_ID = 'openSans'

/** @typedef {{ id: string, label: string, description: string, sans: string, mono: string, googleFonts: string }} FontPair */

/** @type {FontPair[]} */
export const FONT_PAIRS = [
  {
    id: 'openSans',
    label: 'Open Sans',
    description: 'Harbour default — Open Sans Light (300) with SemiBold labels.',
    sans: "'Open Sans Variable', 'Open Sans'",
    mono: "'Open Sans Variable', 'Open Sans'",
    googleFonts: '',
    selfHosted: true,
  },
  {
    id: 'interTight',
    label: 'Inter Tight',
    description: 'Ribbon — Inter Tight at thin weights (200–500).',
    sans: "'Inter Tight Variable', 'Inter Tight'",
    mono: "'Inter Tight Variable', 'Inter Tight'",
    googleFonts: '',
    selfHosted: true,
  },
  {
    id: 'geist',
    label: 'Geist',
    description: 'Desk — Geist with Geist Mono for keys and codes.',
    sans: "'Geist Variable', 'Geist'",
    mono: "'Geist Mono Variable', 'Geist Mono'",
    googleFonts: '',
    selfHosted: true,
  },
  {
    id: 'archivo',
    label: 'Archivo + Space Mono',
    description: 'Manifest — heavy condensed Archivo headings, Space Mono for codes and stamps.',
    sans: "'Archivo Variable', 'Archivo'",
    mono: "'Space Mono'",
    googleFonts: '',
    selfHosted: true,
  },
  {
    id: 'ibmPlex',
    label: 'IBM Plex',
    description: 'House default — Sans + Mono (FreightDesk).',
    sans: "'IBM Plex Sans'",
    mono: "'IBM Plex Mono'",
    googleFonts: '',
    selfHosted: true,
  },
  {
    id: 'inter',
    label: 'Inter',
    description: 'Neutral UI sans with JetBrains Mono.',
    sans: "'Inter'",
    mono: "'JetBrains Mono'",
    googleFonts: 'family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500',
  },
  {
    id: 'manrope',
    label: 'Manrope',
    description: 'Geometric sans with JetBrains Mono.',
    sans: "'Manrope'",
    mono: "'JetBrains Mono'",
    googleFonts: 'family=JetBrains+Mono:wght@400;500&family=Manrope:wght@400;500;600;700',
  },
  {
    id: 'plusJakarta',
    label: 'Plus Jakarta',
    description: 'Soft editorial sans with JetBrains Mono.',
    sans: "'Plus Jakarta Sans'",
    mono: "'JetBrains Mono'",
    googleFonts:
      'family=JetBrains+Mono:wght@400;500&family=Plus+Jakarta+Sans:wght@400;500;600;700',
  },
  {
    id: 'sora',
    label: 'Sora',
    description: 'Editorial display sans with JetBrains Mono.',
    sans: "'Sora'",
    mono: "'JetBrains Mono'",
    googleFonts: 'family=JetBrains+Mono:wght@400;500&family=Sora:wght@400;500;600;700',
  },
]

export const FONT_PAIR_IDS = FONT_PAIRS.map((p) => p.id)

const BY_ID = Object.fromEntries(FONT_PAIRS.map((p) => [p.id, p]))

export function normalizeFontPairId(value) {
  return FONT_PAIR_IDS.includes(value) ? value : DEFAULT_FONT_PAIR_ID
}

/** @returns {FontPair} */
export function resolveFontPair(id) {
  return BY_ID[normalizeFontPairId(id)] || BY_ID[DEFAULT_FONT_PAIR_ID]
}

export function getFontPair(id) {
  return resolveFontPair(id)
}
