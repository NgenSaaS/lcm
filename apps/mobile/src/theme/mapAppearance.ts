import { AppearanceState, defaultAppearance, resolveTokens } from './tokens'

/** Map API / shell appearance payload onto RN appearance state. */
export function mapAppearanceFromApi(raw: unknown): AppearanceState {
  if (!raw || typeof raw !== 'object') return { ...defaultAppearance }
  const r = raw as Record<string, unknown>
  const speed = String(r.animationSpeed ?? r.animation_speed ?? 'normal')
  return {
    themeId: String(r.themeId ?? r.theme_id ?? 'freightDesk'),
    colorMode: String(r.colorMode ?? r.color_mode ?? 'light') as AppearanceState['colorMode'],
    fontPairId: (r.fontPairId ?? r.font_pair_id ?? null) as string | null,
    density: String(r.density ?? 'comfortable'),
    animationSpeed: (['fast', 'normal', 'slow'].includes(speed)
      ? speed
      : 'normal') as AppearanceState['animationSpeed'],
    primaryOverride: (r.primaryOverride ?? r.primary_override ?? null) as string | null,
  }
}

export function primaryFromAppearance(appearance: AppearanceState, systemDark = false) {
  return resolveTokens(appearance, systemDark).primary
}
