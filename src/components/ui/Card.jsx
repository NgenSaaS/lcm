/**
 * Panel surface. Colours come from `--lcm-*`. Hover lift is CSS-only so a motion
 * library glitch cannot blank an entire module page.
 *
 * @param {{ title?: string, subtitle?: string, children?: import('react').ReactNode, className?: string, accent?: string, flush?: boolean, tone?: 'default' | 'freight' }} props
 */
export function Card({ title, subtitle, children, className = '', accent, flush }) {
  return (
    <div
      className={`lcm-card lcm-elev-sm lcm-transition min-w-0 overflow-x-auto border border-[var(--lcm-border)] bg-[var(--lcm-card)] text-[var(--lcm-text,#0f172a)] hover:-translate-y-px ${className}`}
    >
      {accent ? (
        <div className={`h-1 bg-gradient-to-r ${accent}`} aria-hidden />
      ) : (
        <div
          className="h-px bg-gradient-to-r from-transparent via-[var(--lcm-primary)] to-transparent opacity-30"
          aria-hidden
        />
      )}
      <div className={flush ? 'min-w-0' : 'min-w-0 p-4 sm:p-6'}>
        {title ? (
          <div className="mb-4">
            <h3 className="text-lg font-semibold tracking-tight text-[var(--lcm-text,#0f172a)]">{title}</h3>
            {subtitle ? (
              <p className="mt-1 text-sm text-[var(--lcm-text-muted,#556174)]">{subtitle}</p>
            ) : null}
          </div>
        ) : null}
        {children}
      </div>
    </div>
  )
}
