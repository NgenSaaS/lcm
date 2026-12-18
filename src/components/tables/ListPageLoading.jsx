import { Skeleton } from '../ui/Skeleton'

/**
 * Inline loading block for CRM module pages.
 * Prefer rendering the page title outside this so the shell never looks blank.
 */
export function ListPageLoading({ title, subtitle = 'Loading…', showTitle = true }) {
  return (
    <div className="space-y-4">
      {showTitle && title ? (
        <div>
          <h1 className="text-2xl font-bold text-[var(--lcm-text,#0f172a)]">{title}</h1>
          <p className="text-sm text-[var(--lcm-text-muted,#556174)]">{subtitle}</p>
        </div>
      ) : subtitle ? (
        <p className="text-sm text-[var(--lcm-text-muted,#556174)]">{subtitle}</p>
      ) : null}
      <div className="space-y-4">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-96" />
      </div>
    </div>
  )
}
