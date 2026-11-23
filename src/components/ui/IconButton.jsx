/**
 * Icon-only control for table row actions. Each action maps to a semantic token
 * pair, so row actions re-colour with the active theme.
 *
 * @param {'view' | 'edit' | 'delete' | 'pricing' | 'assign'} action
 */
const actionStyles = {
  view: 'border-[var(--lcm-border-strong)] bg-[var(--lcm-surface)] text-[var(--lcm-text-muted)] hover:border-[var(--lcm-primary)] hover:text-[var(--lcm-text)]',
  edit: 'border-[var(--lcm-primary)] bg-[var(--lcm-primary-soft)] text-[var(--lcm-primary-ink)] hover:bg-[var(--lcm-primary)] hover:text-[var(--lcm-primary-contrast)]',
  delete:
    'border-[var(--lcm-danger)] bg-[var(--lcm-danger-soft)] text-[var(--lcm-danger-ink)] hover:bg-[var(--lcm-danger)] hover:text-[var(--lcm-danger-contrast)]',
  pricing:
    'border-[var(--lcm-accent)] bg-[var(--lcm-accent-soft)] text-[var(--lcm-accent-ink)] hover:bg-[var(--lcm-accent)] hover:text-[var(--lcm-accent-contrast)]',
  assign:
    'border-[var(--lcm-info)] bg-[var(--lcm-info-soft)] text-[var(--lcm-info-ink)] hover:bg-[var(--lcm-info)] hover:text-[var(--lcm-info-contrast)]',
}

const base =
  'lcm-transition inline-flex h-9 min-w-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 border px-2 text-sm font-medium disabled:cursor-not-allowed disabled:pointer-events-none disabled:opacity-40'

/** Short visible word for a row action, so people do not have to guess what an icon does (UX-08). */
const SHORT_LABELS = {
  'Add line pricing': 'Price',
  'Assign pricing team': 'Assign',
  'Update status / location': 'Update',
}

export function shortActionLabel(title) {
  const t = String(title || '').trim()
  if (!t) return ''
  if (SHORT_LABELS[t]) return SHORT_LABELS[t]
  return t.split(/\s+/)[0]
}

/**
 * @param {object} props
 * @param {string} props.title  full description, used for the tooltip and screen readers
 * @param {string} [props.label]  visible word; defaults to the first word of `title`
 * @param {boolean} [props.showLabel]  set false for icon-only use outside tables
 */
export function IconButton({
  action = 'view',
  title,
  label,
  showLabel = true,
  className = '',
  type = 'button',
  disabled,
  onClick,
  children,
  ...rest
}) {
  const word = showLabel ? (label ?? shortActionLabel(title)) : ''
  // Keep destructive actions a little apart from the others to avoid mis-clicks.
  const spacing = action === 'delete' && showLabel ? 'ml-2' : ''
  return (
    <button
      {...rest}
      type={type}
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      className={`${base} ${actionStyles[action] || actionStyles.view} ${spacing} ${className}`}
    >
      {children}
      {word ? (
        <span className="hidden text-xs font-semibold xl:inline" aria-hidden>
          {word}
        </span>
      ) : null}
    </button>
  )
}
