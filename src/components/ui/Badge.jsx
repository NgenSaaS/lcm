/**
 * Status pill. Tone names are historical (`blue`, `green`, …) but each now maps
 * to a semantic token pair, so badges re-colour with the active theme.
 */
const tones = {
  neutral: 'bg-[var(--lcm-secondary-soft)] text-[var(--lcm-text)] border-[var(--lcm-border-strong)]',
  blue: 'bg-[var(--lcm-primary-soft)] text-[var(--lcm-primary-ink)] border-[var(--lcm-primary)]',
  green: 'bg-[var(--lcm-success-soft)] text-[var(--lcm-success-ink)] border-[var(--lcm-success)]',
  yellow: 'bg-[var(--lcm-warning-soft)] text-[var(--lcm-warning-ink)] border-[var(--lcm-warning)]',
  red: 'bg-[var(--lcm-danger-soft)] text-[var(--lcm-danger-ink)] border-[var(--lcm-danger)]',
  violet: 'bg-[var(--lcm-accent-soft)] text-[var(--lcm-accent-ink)] border-[var(--lcm-accent)]',
}

export function Badge({ children, tone = 'neutral', className = '' }) {
  return (
    <span
      className={`lcm-badge lcm-badge--${tone} inline-flex items-center border px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide ${tones[tone] || tones.neutral} ${className}`}
    >
      {children}
    </span>
  )
}
