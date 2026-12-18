import { FaIcon } from './FaIcon'

const VARIANT = {
  info: {
    border: 'border-[var(--lcm-info)]',
    bg: 'bg-[var(--lcm-info-soft)]',
    text: 'text-[var(--lcm-info-ink)]',
    icon: 'circle-info',
  },
  success: {
    border: 'border-[var(--lcm-success)]',
    bg: 'bg-[var(--lcm-success-soft)]',
    text: 'text-[var(--lcm-success-ink)]',
    icon: 'circle-check',
  },
  warning: {
    border: 'border-[var(--lcm-warning)]',
    bg: 'bg-[var(--lcm-warning-soft)]',
    text: 'text-[var(--lcm-warning-ink)]',
    icon: 'triangle-exclamation',
  },
  danger: {
    border: 'border-[var(--lcm-danger)]',
    bg: 'bg-[var(--lcm-danger-soft)]',
    text: 'text-[var(--lcm-danger-ink)]',
    icon: 'circle-exclamation',
  },
}

/**
 * Theme-token alert surface — sharp edges (product zero-radius law).
 * @param {'info'|'success'|'warning'|'danger'} variant
 */
export function Alert({
  variant = 'info',
  title,
  children,
  className = '',
  onDismiss,
  icon = true,
  role = 'alert',
}) {
  const v = VARIANT[variant] || VARIANT.info
  return (
    <div
      role={role}
      className={`border px-4 py-3 text-sm ${v.border} ${v.bg} ${v.text} ${className}`}
    >
      <div className="flex flex-wrap items-start gap-3">
        {icon ? (
          <FaIcon icon={v.icon} className="mt-0.5 shrink-0 text-base opacity-90" aria-hidden />
        ) : null}
        <div className="min-w-0 flex-1">
          {title ? <p className="font-semibold">{title}</p> : null}
          {children ? <div className={title ? 'mt-1 opacity-90' : ''}>{children}</div> : null}
        </div>
        {onDismiss ? (
          <button
            type="button"
            className="cursor-pointer shrink-0 border-0 bg-transparent p-0 text-sm font-semibold underline-offset-2 hover:underline"
            onClick={onDismiss}
          >
            Dismiss
          </button>
        ) : null}
      </div>
    </div>
  )
}
