import React, { createContext, useContext, cloneElement, isValidElement } from 'react'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { Textarea } from '../ui/Textarea'

const FIELD_TYPES = new Set(['input', 'select', 'textarea', Input, Select, Textarea])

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
  const msgId = htmlFor && (error || hint || low) ? `${htmlFor}-msg` : undefined
  // Tell assistive tech about required / invalid state and link the hint or error text.
  const a11y = {}
  if (low) a11y['data-confidence'] = 'low'
  if (required) a11y['aria-required'] = true
  if (error) a11y['aria-invalid'] = true
  if (msgId) a11y['aria-describedby'] = msgId
  // Only real form controls take aria-required / aria-invalid; other children keep the
  // previous behaviour (confidence flag only).
  const isControl = isValidElement(children) && FIELD_TYPES.has(children.type)
  const child = isValidElement(children)
    ? cloneElement(children, isControl ? a11y : low ? { 'data-confidence': 'low' } : {})
    : children
  return (
    <div className="space-y-1" data-confidence={low ? 'low' : undefined}>
      {label ? (
        <label
          htmlFor={htmlFor}
          className="app-form-label block text-xs font-semibold uppercase tracking-wide"
        >
          {label}
          {required ? (
            <>
              <span className="text-[var(--lcm-danger)]" aria-hidden>
                {' '}*
              </span>
              <span className="sr-only"> (required)</span>
            </>
          ) : null}
        </label>
      ) : null}
      {child}
      {hint && !error && !low ? (
        <p id={msgId} className="text-xs text-[var(--lcm-text-muted)]">{hint}</p>
      ) : null}
      {low && !error ? (
        <p id={msgId} className="text-xs font-medium" style={{ color: 'var(--lcm-warning-ink)' }}>
          Low confidence — verify
        </p>
      ) : null}
      {error ? (
        <p id={msgId} role="alert" className="text-xs font-medium text-[var(--lcm-danger)]">
          {error}
        </p>
      ) : null}
    </div>
  )
}

/** One-line legend shown at the top of forms that use required markers. */
export function RequiredLegend({ className = '' }) {
  return (
    <p className={`text-xs text-[var(--lcm-text-muted)] ${className}`}>
      Fields marked <span className="font-semibold text-[var(--lcm-danger)]">*</span> are required.
    </p>
  )
}
