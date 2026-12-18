import { useMemo, useState } from 'react'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { SegmentedControl } from '../../components/theme/SegmentedControl'
import { ThemePreview } from '../../components/theme/ThemePreview'
import { TokenColorField } from '../../components/theme/TokenColorField'
import { useAppStore } from '../../store/useAppStore'
import { THEME_PRESETS, isTricolorTheme } from '../../theme/presets'
import { resolveMode, resolveThemeVars, ensureThemeFonts } from '../../theme/applyTheme'
import { useSystemPrefersDark } from '../../theme/useSystemColorScheme'
import {
  ANIMATION_SPEED_OPTIONS,
  DENSITY_OPTIONS,
  SCALAR_TOKENS,
  TOKEN_GROUPS,
} from '../../theme/tokens'
import { PRIMARY_PALETTES, matchPrimaryPalette } from '../../theme/primaryPalettes'
import { FONT_PAIRS } from '../../theme/fontPairs'
import * as crmApi from '../../services/crmApi'
import { isApiMode } from '../../services/apiMode'

const COLOR_MODE_OPTIONS = [
  { value: 'light', label: 'Light', description: 'Always light' },
  { value: 'dark', label: 'Dark', description: 'Always dark' },
  { value: 'system', label: 'Auto', description: 'Follow the operating system' },
]

const HARBOUR_MODE_OPTIONS = [
  { value: 'dark', label: 'Navy', description: 'Navy theme (default)' },
  { value: 'light', label: 'White', description: 'White theme' },
  { value: 'system', label: 'Auto', description: 'Follow the operating system' },
]

const SECTION_HEADING = 'text-xs font-semibold uppercase tracking-wide'

/** Section wrapper — one purpose, one heading, one supporting line. */
function Section({ title, hint, action, children, first = false }) {
  return (
    <section
      className={first ? '' : 'border-t pt-6'}
      style={first ? undefined : { borderColor: 'var(--lcm-border)' }}
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className={SECTION_HEADING} style={{ color: 'var(--lcm-text)' }}>
            {title}
          </h3>
          {hint ? (
            <p className="mt-1 text-xs" style={{ color: 'var(--lcm-text-muted)' }}>
              {hint}
            </p>
          ) : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

/**
 * Theme Manager — preset gallery, colour mode, brand palette, advanced token
 * overrides, density and motion. Every control writes to the appearance slice
 * of the store; the DOM is updated by `ThemeProvider` / `applyThemeToDocument`.
 */
export function SettingsAppearance({ readOnly = false }) {
  const themeId = useAppStore((s) => s.themeId)
  const fontPairId = useAppStore((s) => s.fontPairId)
  const colorMode = useAppStore((s) => s.colorMode)
  const density = useAppStore((s) => s.density)
  const animationSpeed = useAppStore((s) => s.animationSpeed)
  const themeOverrides = useAppStore((s) => s.themeOverrides)
  const setThemeId = useAppStore((s) => s.setThemeId)
  const setFontPairId = useAppStore((s) => s.setFontPairId)
  const setColorMode = useAppStore((s) => s.setColorMode)
  const setDensity = useAppStore((s) => s.setDensity)
  const setAnimationSpeed = useAppStore((s) => s.setAnimationSpeed)
  const setThemeOverride = useAppStore((s) => s.setThemeOverride)
  const resetThemeOverrides = useAppStore((s) => s.resetThemeOverrides)
  const setPrimaryPalette = useAppStore((s) => s.setPrimaryPalette)
  const resetAppearance = useAppStore((s) => s.resetAppearance)

  const prefersDark = useSystemPrefersDark()
  const activeMode = resolveMode(colorMode, prefersDark)
  const [editMode, setEditMode] = useState(activeMode)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [syncStatus, setSyncStatus] = useState('')
  const [syncing, setSyncing] = useState(false)

  // Follow the mode the user is actually looking at, while still allowing them
  // to edit the other palette explicitly.
  const [lastActiveMode, setLastActiveMode] = useState(activeMode)
  if (lastActiveMode !== activeMode) {
    setLastActiveMode(activeMode)
    setEditMode(activeMode)
  }

  /** Effective tokens for the palette being edited, overrides included. */
  const edited = useMemo(
    () =>
      resolveThemeVars({
        themeId,
        colorMode: editMode,
        density,
        animationSpeed,
        overrides: themeOverrides,
      }),
    [themeId, editMode, density, animationSpeed, themeOverrides],
  )

  const syncToWorkspace = async () => {
    if (readOnly || syncing) return
    setSyncing(true)
    setSyncStatus('')
    try {
      const primary =
        themeOverrides?.light?.primary || themeOverrides?.dark?.primary || null
      await crmApi.apiPutAppearanceSettings({
        themeId,
        colorMode,
        fontPairId,
        density,
        animationSpeed,
        primaryOverride: primary || null,
      })
      setSyncStatus('Synced to workspace — mobile Boss console will pick this up.')
    } catch (e) {
      setSyncStatus(e?.message || 'Could not sync appearance to workspace.')
    } finally {
      setSyncing(false)
    }
  }

  /** Same palette without user overrides — the "revert to preset" reference. */
  const pristine = useMemo(
    () => resolveThemeVars({ themeId, colorMode: editMode, density, animationSpeed }),
    [themeId, editMode, density, animationSpeed],
  )

  const previews = useMemo(
    () =>
      THEME_PRESETS.map((preset) => ({
        preset,
        tokens: resolveThemeVars({ themeId: preset.id, colorMode: activeMode }).tokens,
      })),
    [activeMode],
  )

  const modeOverrides = themeOverrides?.[editMode] || {}
  const overrideCount = Object.keys(modeOverrides).length
  const activePalette = matchPrimaryPalette(edited.tokens.primary, editMode)

  const onTokenChange = (key, value) => setThemeOverride(editMode, key, value)

  return (
    <Card
      title="Theme Manager"
      subtitle="Theme, brand colour, spacing and motion. Saved for your whole workspace."
      accent="from-[var(--lcm-primary)] to-[var(--lcm-accent)]"
    >
      <div className="space-y-6">
        {isApiMode() && !readOnly ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" disabled={syncing} onClick={() => void syncToWorkspace()}>
              {syncing ? 'Syncing…' : 'Sync to workspace'}
            </Button>
            {syncStatus ? (
              <p className="text-xs" style={{ color: 'var(--lcm-text-muted)' }}>
                {syncStatus}
              </p>
            ) : (
              <p className="text-xs" style={{ color: 'var(--lcm-text-muted)' }}>
                Saves themeId, colour mode, density and motion for Boss Console and other devices.
              </p>
            )}
          </div>
        ) : null}
        <Section
          first
          title="Theme preset"
          hint="Presets change colour, elevation, typeface and motion timing only — never layout, spacing or corner radius."
        >
          <div
            role="radiogroup"
            aria-label="Theme preset"
            className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
          >
            {previews.map(({ preset, tokens }) => {
              const active = preset.id === themeId
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={readOnly}
                  onClick={() => setThemeId(preset.id)}
                  className="lcm-transition group border p-2 text-left disabled:pointer-events-none disabled:opacity-45"
                  style={{
                    borderColor: active ? 'var(--lcm-primary)' : 'var(--lcm-border)',
                    boxShadow: active ? 'var(--lcm-shadow-md)' : 'none',
                    background: 'var(--lcm-surface)',
                    outline: active ? '1px solid var(--lcm-primary)' : 'none',
                  }}
                >
                  <ThemePreview
                    tokens={tokens}
                    fontFamily={
                      FONT_PAIRS.find((p) => p.id === fontPairId)?.sans || preset.fonts?.sans
                    }
                  />
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span
                      className="truncate text-sm font-semibold"
                      style={{ color: 'var(--lcm-text)' }}
                    >
                      {preset.label}
                    </span>
                    {active ? (
                      <span
                        className="shrink-0 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                        style={{
                          background: 'var(--lcm-primary)',
                          color: 'var(--lcm-primary-contrast)',
                        }}
                      >
                        Active
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs" style={{ color: 'var(--lcm-text-muted)' }}>
                    {preset.description}
                  </p>
                </button>
              )
            })}
          </div>
        </Section>

        <Section
          title="Colour mode"
          hint="Auto follows the operating system and switches as it changes."
        >
          <SegmentedControl
            label="Colour mode"
            value={colorMode}
            options={isTricolorTheme(themeId) ? HARBOUR_MODE_OPTIONS : COLOR_MODE_OPTIONS}
            onChange={setColorMode}
            disabled={readOnly}
          />
        </Section>

        <Section
          title="Brand colour"
          hint="Sets the primary for both modes. Hover, tint, focus ring and readable ink are derived automatically."
        >
          <div className="flex flex-wrap gap-2">
            {PRIMARY_PALETTES.map((palette) => {
              const swatch = editMode === 'dark' ? palette.dark : palette.light
              const active = activePalette === palette.id
              return (
                <button
                  key={palette.id}
                  type="button"
                  disabled={readOnly}
                  aria-pressed={active}
                  title={palette.label}
                  onClick={() => setPrimaryPalette(palette.id)}
                  className="lcm-transition flex items-center gap-2 border px-2 py-1.5 text-xs font-semibold disabled:pointer-events-none disabled:opacity-45"
                  style={{
                    borderColor: active ? 'var(--lcm-primary)' : 'var(--lcm-border)',
                    background: active ? 'var(--lcm-primary-soft)' : 'var(--lcm-surface)',
                    color: 'var(--lcm-text)',
                  }}
                >
                  <span className="h-4 w-4 shrink-0" style={{ background: swatch }} data-theme-preview="" aria-hidden />
                  {palette.label}
                </button>
              )
            })}
          </div>
        </Section>

        <Section
          title="Fonts"
          hint="Google Fonts load with font-display: swap — system fonts show until the webfont arrives. Only the active pair is downloaded."
        >
          <div
            className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3"
            role="radiogroup"
            aria-label="Font pair"
          >
            {FONT_PAIRS.map((pair) => {
              const active = fontPairId === pair.id
              return (
                <button
                  key={pair.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={readOnly}
                  onMouseEnter={() => ensureThemeFonts({ googleFonts: pair.googleFonts, id: pair.id })}
                  onFocus={() => ensureThemeFonts({ googleFonts: pair.googleFonts, id: pair.id })}
                  onClick={() => setFontPairId(pair.id)}
                  className="lcm-transition border p-3 text-left disabled:pointer-events-none disabled:opacity-45"
                  style={{
                    borderColor: active ? 'var(--lcm-primary)' : 'var(--lcm-border)',
                    boxShadow: active ? 'var(--lcm-shadow-md)' : 'none',
                    background: 'var(--lcm-surface)',
                    outline: active ? '1px solid var(--lcm-primary)' : 'none',
                  }}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className="text-2xl font-semibold leading-none"
                      style={{ fontFamily: `${pair.sans}, system-ui, sans-serif`, color: 'var(--lcm-text)' }}
                    >
                      Aa
                    </span>
                    <span
                      className="text-xs"
                      style={{
                        fontFamily: `${pair.mono}, ui-monospace, monospace`,
                        color: 'var(--lcm-text-muted)',
                      }}
                    >
                      123 ID
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold" style={{ color: 'var(--lcm-text)' }}>
                      {pair.label}
                    </span>
                    {active ? (
                      <span
                        className="shrink-0 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                        style={{
                          background: 'var(--lcm-primary)',
                          color: 'var(--lcm-primary-contrast)',
                        }}
                      >
                        Active
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs" style={{ color: 'var(--lcm-text-muted)' }}>
                    {pair.description}
                  </p>
                </button>
              )
            })}
          </div>
        </Section>

        <Section
          title="Density"
          hint="Rescales control height and table row rhythm. Spacing scale, type scale and layout are unaffected."
        >
          <SegmentedControl
            label="Density"
            value={density}
            options={DENSITY_OPTIONS}
            onChange={setDensity}
            disabled={readOnly}
          />
          <p className="mt-2 text-xs" style={{ color: 'var(--lcm-text-muted)' }}>
            {DENSITY_OPTIONS.find((d) => d.value === density)?.description}
          </p>
        </Section>

        <Section title="Motion" hint="Scales transition timing; all easing stays ease-out.">
          <SegmentedControl
            label="Animation speed"
            value={animationSpeed}
            options={ANIMATION_SPEED_OPTIONS}
            onChange={setAnimationSpeed}
            disabled={readOnly}
          />
        </Section>

        <Section
          title="Advanced tokens"
          hint={`Fine-tune individual colours for the ${editMode} palette. ${overrideCount} override${overrideCount === 1 ? '' : 's'} active.`}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <SegmentedControl
                label="Palette being edited"
                value={editMode}
                options={[
                  { value: 'light', label: 'Light palette' },
                  { value: 'dark', label: 'Dark palette' },
                ]}
                onChange={setEditMode}
              />
              <Button
                type="button"
                variant="ghost"
                onClick={() => setAdvancedOpen((v) => !v)}
                aria-expanded={advancedOpen}
              >
                {advancedOpen ? 'Hide' : 'Customise'}
              </Button>
            </div>
          }
        >
          {advancedOpen ? (
            <div className="space-y-6">
              {TOKEN_GROUPS.map((group) => (
                <div key={group.id}>
                  <p
                    className="mb-1 text-[11px] font-bold uppercase tracking-[0.12em]"
                    style={{ color: 'var(--lcm-text)' }}
                  >
                    {group.label}
                  </p>
                  <p className="mb-3 text-xs" style={{ color: 'var(--lcm-text-muted)' }}>
                    {group.hint}
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {group.tokens.map((token) => (
                      <TokenColorField
                        key={token.key}
                        tokenKey={token.key}
                        label={token.label}
                        value={edited.tokens[token.key]}
                        presetValue={pristine.tokens[token.key]}
                        overridden={modeOverrides[token.key] !== undefined}
                        tokens={edited.tokens}
                        disabled={readOnly}
                        onChange={onTokenChange}
                      />
                    ))}
                  </div>
                </div>
              ))}

              <div>
                <p
                  className="mb-3 text-[11px] font-bold uppercase tracking-[0.12em]"
                  style={{ color: 'var(--lcm-text)' }}
                >
                  Feel
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  {SCALAR_TOKENS.map((scalar) => {
                    const current = Number(edited.tokens[scalar.key] ?? scalar.default)
                    return (
                      <div key={scalar.key}>
                        <label
                          htmlFor={`scalar-${scalar.key}`}
                          className="mb-1 flex items-baseline justify-between text-[11px] font-semibold uppercase tracking-wide"
                          style={{ color: 'var(--lcm-text-muted)' }}
                        >
                          {scalar.label}
                          <span className="font-mono normal-case">{current.toFixed(1)}×</span>
                        </label>
                        <input
                          id={`scalar-${scalar.key}`}
                          type="range"
                          min={scalar.min}
                          max={scalar.max}
                          step={scalar.step}
                          value={current}
                          disabled={readOnly}
                          onChange={(e) => onTokenChange(scalar.key, e.target.value)}
                          className="w-full"
                          style={{ accentColor: 'var(--lcm-primary)' }}
                        />
                      </div>
                    )
                  })}
                </div>
              </div>

              <div
                className="flex flex-wrap items-center gap-3 border-t pt-4"
                style={{ borderColor: 'var(--lcm-border)' }}
              >
                <Button
                  type="button"
                  variant="outline"
                  disabled={readOnly || overrideCount === 0}
                  onClick={() => resetThemeOverrides(editMode)}
                >
                  Reset {editMode} overrides
                </Button>
                <Button type="button" variant="ghost" disabled={readOnly} onClick={resetAppearance}>
                  Restore all defaults
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-xs" style={{ color: 'var(--lcm-text-muted)' }}>
              Overrides layer on top of the preset, so switching presets keeps your brand tweaks.
            </p>
          )}
        </Section>
      </div>
    </Card>
  )
}
