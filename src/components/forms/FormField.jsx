import React, { createContext, useContext, cloneElement, isValidElement } from 'react'

/** Map of FormField `htmlFor` → 0–1 confidence from AI extract. */
export const FieldConfidenceContext = createContext(null)

export const LOW_CONFIDENCE = 0.85

export function isLowConfidence(conf) {
  return conf != null && Number(conf) < LOW_CONFIDENCE
}

export function FormField({ label, htmlFor, error, hint, children, required, confidence }) {
  const map = useContext(FieldConfidenceContext)
  const conf = confidence ?? (htmlFor && map ? map[htmlFor] : undefined)
  const low = isLowConfidence(conf)
  const child = isValidElement(children)
    ? cloneElement(children, low ? { 'data-confidence': 'low' } : {})
    : children
  return (
    <div className="space-y-1" data-confidence={low ? 'low' : undefined}>
      {label ? (
        <label
          htmlFor={htmlFor}
          className="app-form-label block text-xs font-semibold uppercase tracking-wide"
        >
          {label}
          {required ? <span className="text-[var(--lcm-danger)]"> *</span> : null}
        </label>
      ) : null}
      {child}
      {hint && !error && !low ? (
        <p className="text-xs text-[var(--lcm-text-muted)]">{hint}</p>
      ) : null}
      {low && !error ? (
        <p className="text-xs font-medium" style={{ color: 'var(--lcm-warning-ink)' }}>
          Low confidence — verify
        </p>
      ) : null}
      {error ? (
        <p className="text-xs font-medium text-[var(--lcm-danger)]">{error}</p>
      ) : null}
    </div>
  )
}
