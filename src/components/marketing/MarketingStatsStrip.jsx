import { MarketingRevealItem, MarketingRevealStagger } from './MarketingReveal'

const STATS = [
  { value: '1 desk', label: 'Shared pipeline', hint: 'Sales + pricing aligned' },
  { value: 'Faster', label: 'Quote turnaround', hint: 'Freight fields built-in' },
  { value: 'Less', label: 'Status chasing', hint: 'Portal for shippers' },
  { value: '1 day', label: 'Demo review', hint: 'Usual response SLA' },
]

/**
 * Outcome-oriented highlights strip.
 */
export function MarketingStatsStrip() {
  return (
    <section className="bg-[var(--lcm-primary,#2563eb)]" aria-label="Product highlights">
      <MarketingRevealStagger className="mx-auto grid max-w-6xl grid-cols-2 divide-x divide-y divide-white/15 lg:grid-cols-4 lg:divide-y-0">
        {STATS.map((s) => (
          <MarketingRevealItem key={s.label} className="px-6 py-10 text-center text-white">
            <div className="mx-auto mb-3 h-1 w-8 bg-[var(--lcm-danger,#dc2626)]" aria-hidden />
            <div className="text-3xl font-bold tracking-tight sm:text-4xl">{s.value}</div>
            <div className="mt-2 text-sm font-semibold uppercase tracking-wide">{s.label}</div>
            <div className="mt-1 text-xs text-blue-100">{s.hint}</div>
          </MarketingRevealItem>
        ))}
      </MarketingRevealStagger>
    </section>
  )
}
