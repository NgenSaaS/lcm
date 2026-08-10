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
  'lcm-transition inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center border text-sm font-medium disabled:cursor-not-allowed disabled:pointer-events-none disabled:opacity-40'

export function IconButton({ action = 'view', title, className = '', type = 'button', disabled, onClick, children }) {
  return (
    <button
      type={type}
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      className={`${base} ${actionStyles[action] || actionStyles.view} ${className}`}
    >
      {children}
    </button>
  )
}
