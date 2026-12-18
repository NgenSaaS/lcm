/**
 * One overridable colour token: swatch picker, hex entry, contrast warning and a
 * per-token revert to the preset value.
 */
import { contrastRatio } from '../../theme/tokens'

const CONTRAST_CHECKED_AGAINST = {
  text: 'bg',
  textMuted: 'bg',
  link: 'surface',
  icon: 'surface',
  primary: 'surface',
}

/**
 * @param {{
 *   tokenKey: string,
 *   label: string,
 *   value: string,
 *   presetValue: string,
 *   overridden: boolean,
 *   tokens: Record<string, string>,
 *   disabled?: boolean,
 *   onChange: (key: string, value: string | null) => void,
 * }} props
 */
export function TokenColorField({
  tokenKey,
  label,
  value,
  presetValue,
  overridden,
  tokens,
  disabled = false,
  onChange,
}) {
  const against = CONTRAST_CHECKED_AGAINST[tokenKey]
  const ratio = against && tokens?.[against] ? contrastRatio(value, tokens[against]) : null
  const failsAA = ratio !== null && ratio < 4.5

  return (
    <div className="min-w-0" data-theme-preview="">
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <label
          htmlFor={`token-${tokenKey}`}
          className="truncate text-[11px] font-semibold uppercase tracking-wide"
          style={{ color: 'var(--lcm-text-muted)' }}
        >
          {label}
        </label>
        {overridden ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(tokenKey, null)}
            className="lcm-transition shrink-0 text-[10px] font-semibold uppercase tracking-wide disabled:opacity-45"
            style={{ color: 'var(--lcm-link)' }}
          >
            Reset
          </button>
        ) : null}
      </div>
      <div className="flex items-stretch border" style={{ borderColor: 'var(--lcm-border)' }}>
        <input
          id={`token-${tokenKey}`}
          type="color"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(tokenKey, e.target.value)}
          aria-label={`${label} colour`}
          className="h-8 w-9 shrink-0 cursor-pointer border-0 bg-transparent p-0.5 disabled:cursor-not-allowed"
        />
        <input
          type="text"
          value={value}
          disabled={disabled}
          spellCheck={false}
          aria-label={`${label} hex value`}
          onChange={(e) => {
            const next = e.target.value.trim()
            if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(next)) onChange(tokenKey, next)
          }}
          className="min-w-0 flex-1 border-0 px-2 font-mono text-xs outline-none"
          style={{ background: 'var(--lcm-surface)', color: 'var(--lcm-text)' }}
        />
      </div>
      {failsAA ? (
        <p className="mt-1 text-[10px] font-medium" style={{ color: 'var(--lcm-danger)' }}>
          Contrast {ratio.toFixed(1)}:1 — below WCAG AA (4.5:1)
        </p>
      ) : presetValue && presetValue !== value ? (
        <p className="mt-1 font-mono text-[10px]" style={{ color: 'var(--lcm-text-muted)' }}>
          preset {presetValue}
        </p>
      ) : null}
    </div>
  )
}
