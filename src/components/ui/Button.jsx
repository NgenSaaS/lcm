import { forwardRef } from 'react'
import { Link } from 'react-router'

/**
 * Semantic variants:
 * - primary — main positive action (submit, save, create)
 * - outline — secondary positive (edit, optional affirmations)
 * - neutral — informational / safe (view, read-only)
 * - danger — destructive (delete, remove, clear)
 * - ghost — cancel / low emphasis
 * - warning — caution (rare)
 * - success — additive “go” in a green context (e.g. line items)
 * - sidebar — layout nav
 *
 * Colours come from `--lcm-*` and sizing from `--lcm-density-*`, so a preset or
 * density change needs no edits here. Pass `to` to render a router <Link>.
 */
const variants = {
  primary:
    'lcm-elev-sm bg-[var(--lcm-primary)] text-[var(--lcm-primary-contrast)] border border-[var(--lcm-primary-hover)] hover:bg-[var(--lcm-primary-hover)]',
  outline:
    'bg-transparent border-2 border-[var(--lcm-primary)] text-[var(--lcm-primary)] hover:bg-[var(--lcm-primary-soft)]',
  neutral:
    'bg-[var(--lcm-surface)] border border-[var(--lcm-border-strong)] text-[var(--lcm-text)] hover:bg-[var(--lcm-primary-soft)] hover:border-[var(--lcm-primary)]',
  danger:
    'lcm-elev-sm bg-[var(--lcm-danger)] text-[var(--lcm-danger-contrast)] border border-[var(--lcm-danger-hover)] hover:bg-[var(--lcm-danger-hover)]',
  success:
    'lcm-elev-sm bg-[var(--lcm-success)] text-[var(--lcm-success-contrast)] border border-[var(--lcm-success)] hover:brightness-95',
  warning:
    'lcm-elev-sm bg-[var(--lcm-warning)] text-[var(--lcm-warning-contrast)] border border-[var(--lcm-warning)] hover:brightness-95',
  ghost:
    'bg-[var(--lcm-surface)] border border-[var(--lcm-border)] text-[var(--lcm-text-muted)] hover:bg-[var(--lcm-primary-soft)] hover:text-[var(--lcm-text)]',
  sidebar:
    'w-full border-l-[3px] border-transparent bg-transparent text-left text-[var(--lcm-sidebar-text-muted)] hover:bg-[var(--lcm-sidebar-hover)] hover:text-[var(--lcm-sidebar-text)]',
}

/*
 * Sizing comes from density padding rather than a min-height, so existing
 * per-call-site overrides (`!py-1`, `!px-3`) still produce compact buttons.
 */
const baseClass =
  'lcm-transition inline-flex cursor-pointer items-center justify-center gap-2 px-[var(--lcm-density-pad-x)] py-[var(--lcm-density-pad-y)] text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-45 disabled:pointer-events-none'

export const Button = forwardRef(function Button(
  { className = '', variant = 'primary', type = 'button', disabled, to, ...props },
  ref,
) {
  const cls = `lcm-btn lcm-btn--${variant} ${baseClass} ${variants[variant] || variants.primary} ${className}`
  if (to) {
    return <Link ref={ref} to={to} className={cls} {...props} />
  }
  return (
    <button ref={ref} type={type} disabled={disabled} className={cls} {...props} />
  )
})
