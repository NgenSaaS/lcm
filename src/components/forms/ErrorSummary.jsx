import { forwardRef } from 'react'

/**
 * Lists what blocks a save, with links that jump to each field. Render it above a form
 * and focus it after a failed submit (UX-02). Field labels come from `labels`, keyed
 * like `errors`; `targets` optionally maps an error key to a different element id.
 */
export const ErrorSummary = forwardRef(function ErrorSummary({ errors, labels = {}, targets = {} }, ref) {
  const entries = Object.entries(errors || {}).filter(([, msg]) => msg)
  if (!entries.length) return null
  function jump(e, id) {
    e.preventDefault()
    const el = document.getElementById(id)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    if (typeof el.focus === 'function') el.focus({ preventScroll: true })
  }
  return (
    <div ref={ref} tabIndex={-1} role="alert" className="lcm-error-summary" data-testid="form-error-summary">
      <p className="text-sm font-semibold">
        {entries.length === 1 ? 'One thing to fix before saving:' : `${entries.length} things to fix before saving:`}
      </p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
        {entries.map(([key, msg]) => {
          const id = targets[key] || key
          return (
            <li key={key}>
              <a href={`#${id}`} onClick={(e) => jump(e, id)}>
                {labels[key] || key}
              </a>
              : {msg}
            </li>
          )
        })}
      </ul>
    </div>
  )
})
