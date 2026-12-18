/**
 * Sharp-edged segmented control with full radiogroup semantics: arrow keys move
 * between options, the active option is the only tab stop.
 */
import { useCallback, useRef } from 'react'

/**
 * @param {{
 *   label: string,
 *   value: string,
 *   options: Array<{ value: string, label: string, description?: string }>,
 *   onChange: (value: string) => void,
 *   disabled?: boolean,
 *   className?: string,
 * }} props
 */
export function SegmentedControl({ label, value, options, onChange, disabled = false, className = '' }) {
  const ref = useRef(null)

  const onKeyDown = useCallback(
    (event) => {
      const delta = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
      if (!delta || disabled) return
      event.preventDefault()
      const index = options.findIndex((o) => o.value === value)
      const next = options[(index + delta + options.length) % options.length]
      onChange(next.value)
      ref.current?.querySelector(`[data-value="${next.value}"]`)?.focus()
    },
    [disabled, onChange, options, value],
  )

  return (
    <div
      ref={ref}
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={`inline-flex flex-wrap border ${className}`}
      style={{ borderColor: 'var(--lcm-border)' }}
    >
      {options.map((opt, i) => {
        const active = opt.value === value
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            data-value={opt.value}
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            disabled={disabled}
            title={opt.description}
            onClick={() => onChange(opt.value)}
            className="lcm-transition px-3 text-xs font-semibold disabled:pointer-events-none disabled:opacity-45"
            style={{
              minHeight: 'var(--lcm-density-control-h)',
              paddingBlock: 'var(--lcm-density-pad-y)',
              background: active ? 'var(--lcm-primary)' : 'var(--lcm-surface)',
              color: active ? 'var(--lcm-primary-contrast)' : 'var(--lcm-text-muted)',
              borderLeft: i === 0 ? 'none' : '1px solid var(--lcm-border)',
            }}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}
