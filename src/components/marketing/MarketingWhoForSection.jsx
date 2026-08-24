import { MARKETING_WHO_FOR } from '../../config/marketingCopy'
import { MarketingReveal, MarketingRevealItem, MarketingRevealStagger } from './MarketingReveal'

export function MarketingWhoForSection() {
  return (
    <section id="who-for" className="border-t border-[var(--lcm-border,#e2e8f0)] bg-white">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-8 sm:py-20">
        <MarketingReveal className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-[var(--lcm-primary,#2563eb)]">
            Who it&apos;s for
          </p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Built for freight commercial desks
          </h2>
          <p className="mt-3 text-sm text-slate-600 sm:text-base">
            Primary ICP: forwarders with 5–50 seat sales and pricing teams. Enterprise tier
            available for larger desks.
          </p>
        </MarketingReveal>
        <MarketingRevealStagger className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {MARKETING_WHO_FOR.map((p) => (
            <MarketingRevealItem
              key={p.role}
              className="border border-[var(--lcm-border,#e2e8f0)] border-t-[3px] border-t-[var(--lcm-primary,#2563eb)] bg-[var(--lcm-bg,#f8fafc)] p-5"
            >
              <h3 className="text-sm font-bold uppercase tracking-wide text-slate-900">{p.role}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{p.benefit}</p>
            </MarketingRevealItem>
          ))}
        </MarketingRevealStagger>
      </div>
    </section>
  )
}
