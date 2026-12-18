import { MARKETING_INTEGRATIONS } from '../../config/marketingCopy'
import { MarketingReveal } from './MarketingReveal'

export function MarketingIntegrationsSection() {
  const { available, planned, boundaries } = MARKETING_INTEGRATIONS

  return (
    <section id="integrations" className="border-t border-[var(--lcm-border,#e2e8f0)] bg-white">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-8 sm:py-20">
        <MarketingReveal className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-[var(--lcm-primary,#2563eb)]">
            Integrations & boundaries
          </p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Connect what you need — know what we don&apos;t replace
          </h2>
        </MarketingReveal>
        <div className="mt-10 grid gap-8 lg:grid-cols-2">
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wide text-slate-900">Available today</h3>
            <ul className="mt-3 space-y-2 text-sm text-slate-600">
              {available.map((item) => (
                <li key={item} className="flex gap-2">
                  <span className="text-[var(--lcm-primary,#2563eb)]" aria-hidden>—</span>
                  {item}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wide text-slate-900">Planned / partner-led</h3>
            <ul className="mt-3 space-y-2 text-sm text-slate-600">
              {planned.map((item) => (
                <li key={item} className="flex gap-2">
                  <span className="text-slate-400" aria-hidden>—</span>
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </div>
        <p className="mt-8 border-l-4 border-[var(--lcm-danger,#dc2626)] bg-[var(--lcm-bg,#f8fafc)] px-5 py-4 text-sm leading-relaxed text-slate-700">
          {boundaries}
        </p>
      </div>
    </section>
  )
}
