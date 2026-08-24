import { MARKETING_REPLACE } from '../../config/marketingCopy'
import { FaIcon } from '../ui/FaIcon'
import { MarketingReveal, MarketingRevealItem, MarketingRevealStagger } from './MarketingReveal'

export function MarketingReplaceSection() {
  return (
    <section id="replace" className="border-t border-[var(--lcm-border,#e2e8f0)] bg-slate-950 text-white">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-8 sm:py-20">
        <MarketingReveal className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-[var(--lcm-danger,#f87171)]">
            What you replace
          </p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
            Stop juggling tools that were never built for freight sales
          </h2>
        </MarketingReveal>
        <MarketingRevealStagger className="mt-10 space-y-3">
          {MARKETING_REPLACE.map((row) => (
            <MarketingRevealItem
              key={row.before}
              className="grid gap-3 border border-white/10 bg-slate-900 p-4 sm:grid-cols-[1fr_auto_1fr] sm:items-center sm:gap-4"
            >
              <span className="text-sm text-slate-400 line-through decoration-red-400/60">
                {row.before}
              </span>
              <FaIcon icon="arrow-right" className="hidden text-[var(--lcm-primary,#60a5fa)] sm:block" aria-hidden />
              <span className="text-sm font-medium text-slate-100">{row.after}</span>
            </MarketingRevealItem>
          ))}
        </MarketingRevealStagger>
      </div>
    </section>
  )
}
