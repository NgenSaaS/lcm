/**
 * Header shortcut for theme + colour mode. Deliberately not a second Theme
 * Manager: preset, mode, density and a link to the full panel — nothing else.
 */
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useAppStore } from '../../store/useAppStore'
import { THEME_PRESETS, isTricolorTheme } from '../../theme/presets'
import { DENSITY_OPTIONS } from '../../theme/tokens'
import { SegmentedControl } from './SegmentedControl'

const MODE_OPTIONS = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'Auto' },
]

/** Harbour names its modes after the two themes: Navy (dark) and White (light). */
const HARBOUR_MODE_OPTIONS = [
  { value: 'dark', label: 'Navy' },
  { value: 'light', label: 'White' },
  { value: 'system', label: 'Auto' },
]

export function ThemeQuickSwitch() {
  const themeId = useAppStore((s) => s.themeId)
  const colorMode = useAppStore((s) => s.colorMode)
  const density = useAppStore((s) => s.density)
  const setThemeId = useAppStore((s) => s.setThemeId)
  const setColorMode = useAppStore((s) => s.setColorMode)
  const setDensity = useAppStore((s) => s.setDensity)

  const [open, setOpen] = useState(false)
  const wrapRef = useRef(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e) => {
      if (!wrapRef.current?.contains(e.target)) setOpen(false)
    }
    const onKeyDown = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div ref={wrapRef} className="relative no-print">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Theme settings"
        data-testid="theme-quick-switch"
        onClick={() => setOpen((v) => !v)}
        className="lcm-transition flex cursor-pointer items-center gap-2 border px-2.5 text-xs font-semibold"
        style={{
          minHeight: 'var(--lcm-density-control-h)',
          borderColor: open ? 'var(--lcm-primary)' : 'var(--lcm-border)',
          background: open ? 'var(--lcm-primary-soft)' : 'var(--lcm-surface)',
          color: 'var(--lcm-text)',
        }}
      >
        <span className="h-3.5 w-3.5" style={{ background: 'var(--lcm-primary)' }} aria-hidden />
        <span className="hidden sm:inline">Theme</span>
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Theme settings"
          className="absolute right-0 top-[calc(100%+0.375rem)] z-50 w-64 border p-3"
          style={{
            background: 'var(--lcm-surface-elevated)',
            borderColor: 'var(--lcm-border)',
            boxShadow: 'var(--lcm-shadow-lg)',
          }}
        >
          <p
            className="mb-2 text-[10px] font-bold uppercase tracking-[0.16em]"
            style={{ color: 'var(--lcm-text-muted)' }}
          >
            Preset
          </p>
          <div className="mb-3 grid gap-1">
            {THEME_PRESETS.map((preset) => {
              const active = preset.id === themeId
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setThemeId(preset.id)}
                  className="lcm-transition flex items-center gap-2 px-2 py-1.5 text-left text-xs font-medium"
                  style={{
                    background: active ? 'var(--lcm-primary-soft)' : 'transparent',
                    color: active ? 'var(--lcm-primary-ink, var(--lcm-primary))' : 'var(--lcm-text)',
                  }}
                >
                  <span
                    className="h-3 w-3 shrink-0 border"
                    data-theme-preview=""
                    style={{
                      background: (preset.light || {}).primary,
                      borderColor: 'var(--lcm-border)',
                    }}
                    aria-hidden
                  />
                  <span className="truncate">{preset.label}</span>
                </button>
              )
            })}
          </div>

          <p
            className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.16em]"
            style={{ color: 'var(--lcm-text-muted)' }}
          >
            Mode
          </p>
          <SegmentedControl
            label="Colour mode"
            value={colorMode}
            options={isTricolorTheme(themeId) ? HARBOUR_MODE_OPTIONS : MODE_OPTIONS}
            onChange={setColorMode}
            className="mb-3 w-full"
          />

          <p
            className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.16em]"
            style={{ color: 'var(--lcm-text-muted)' }}
          >
            Density
          </p>
          <SegmentedControl
            label="Density"
            value={density}
            options={DENSITY_OPTIONS.map((d) => ({ ...d, label: d.shortLabel }))}
            onChange={setDensity}
            className="mb-3 w-full"
          />

          <Link
            to="/settings"
            onClick={() => setOpen(false)}
            className="lcm-transition block text-xs font-semibold underline-offset-2 hover:underline"
            style={{ color: 'var(--lcm-link)' }}
          >
            Open Theme Manager
          </Link>
        </div>
      ) : null}
    </div>
  )
}
