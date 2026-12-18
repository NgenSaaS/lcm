import { Button } from '../ui/Button'

/**
 * Standard form footer: primary submit (pass as child) + Reset + optional Back to list.
 * Place the submit Button as `children` (type="submit" variant="primary").
 *
 * `sticky` keeps the bar pinned to the bottom of the viewport on long forms, so Save is
 * always one click away (UX-04). `status` is optional short text shown beside the buttons
 * (for example "Draft saved 10:42").
 */
export function FormActions({
  children,
  onReset,
  resetLabel = 'Reset',
  onCancel,
  cancelLabel = 'Back to list',
  sticky = false,
  status = null,
}) {
  const buttons = (
    <>
      {children}
      {onReset ? (
        <Button type="button" variant="ghost" onClick={onReset}>
          {resetLabel}
        </Button>
      ) : null}
      {onCancel ? (
        <Button type="button" variant="ghost" onClick={onCancel}>
          {cancelLabel}
        </Button>
      ) : null}
      {status ? (
        <span className="text-xs text-[var(--lcm-text-muted)]" role="status" aria-live="polite">
          {status}
        </span>
      ) : null}
    </>
  )
  if (!sticky) {
    return <div className="flex flex-wrap items-center gap-2 md:col-span-2">{buttons}</div>
  }
  return (
    <div className="lcm-sticky-actions md:col-span-2" data-sticky-actions>
      <div className="flex flex-wrap items-center gap-2">{buttons}</div>
    </div>
  )
}
