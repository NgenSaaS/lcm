import { Link } from 'react-router'
import { MarketingReveal } from './MarketingReveal'

/**
 * Full-bleed CTA band — blue primary, red secondary action.
 */
export function MarketingCtaBand() {
  return (
    <section className="relative overflow-hidden bg-[var(--lcm-primary,#2563eb)]">
      <div
        className="pointer-events-none absolute inset-y-0 right-0 w-1/3 bg-[var(--lcm-danger,#dc2626)]/25"
        aria-hidden
      />
      <MarketingReveal className="relative mx-auto flex max-w-6xl flex-col gap-6 px-4 py-14 sm:flex-row sm:items-center sm:justify-between sm:px-8 sm:py-16">
        <div className="max-w-xl text-white">
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-blue-100">
            Ready when you are
          </p>
          <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
            Request a guided sandbox trial for your freight desk.
          </h2>
          <p className="mt-2 text-sm text-blue-100">
            We usually review every request within one business day, then provision a trial workspace
            with a countdown in-app.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            to="/request-demo"
            className="bg-white px-5 py-3 text-sm font-bold text-[var(--lcm-primary,#2563eb)] hover:bg-blue-50"
          >
            Request a demo
          </Link>
          <Link
            to="/contact"
            className="border border-white/40 bg-[var(--lcm-danger,#dc2626)] px-5 py-3 text-sm font-bold text-white hover:bg-[var(--lcm-danger-hover,#b91c1c)]"
          >
            Contact sales
          </Link>
        </div>
      </MarketingReveal>
    </section>
  )
}
