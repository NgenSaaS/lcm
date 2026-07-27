export function FormField({ label, htmlFor, error, hint, children, required }) {
  return (
    <div className="space-y-1">
      {label ? (
        <label
          htmlFor={htmlFor}
          className="app-form-label block text-xs font-semibold uppercase tracking-wide"
        >
          {label}
          {required ? <span className="text-[var(--lcm-danger)]"> *</span> : null}
        </label>
      ) : null}
      {children}
      {hint && !error ? (
        <p className="text-xs text-[var(--lcm-text-muted)]">{hint}</p>
      ) : null}
      {error ? (
        <p className="text-xs font-medium text-[var(--lcm-danger)]">{error}</p>
      ) : null}
    </div>
  )
}
