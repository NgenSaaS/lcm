import { Link } from 'react-router'
import { FaIcon } from '../ui/FaIcon'
import { MarketingReveal, MarketingRevealItem, MarketingRevealStagger } from './MarketingReveal'

const PLANS = [
  {
    id: 'starter',
    name: 'Starter',
    seats: 5,
    featured: false,
    features: [
      'Enquiry → quote → invoice pipeline',
      'Client portal',
      'Branding',
      'Bulk import',
      'Audit log',
      '5 team seats',
    ],
  },
  {
    id: 'growth',
    name: 'Growth',
    seats: 20,
    featured: true,
    features: [
      'Everything in Starter',
      'Reports & dashboards',
      'Branding',
      'Bulk import',
      'Audit log',
      '20 team seats',
    ],
  },
  {
    id: 'business',
    name: 'Business',
    seats: 100,
    featured: false,
    features: [
      'Everything in Growth',
      'API access',
      'SSO options',
      'Reports & dashboards',
      'Audit log',
      '100 team seats',
    ],
  },
]

/**
 * Fexo-style pricing table — large seat display, checklists, Popular plan, stagger enter.
 */
export function MarketingPricing() {
  return (
    <section id="pricing" className="border-t border-[var(--lcm-border,#e2e8f0)] bg-[var(--lcm-bg,#f8fafc)]">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-8 sm:py-20">
        <MarketingReveal className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-[var(--lcm-danger,#dc2626)]">
            Pricing plans
          </p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Choose the seat tier for your desk
          </h2>
          <p className="mt-3 text-sm text-slate-600 sm:text-base">
            Transparent entitlements from our plan catalog. Request a demo for commercial pricing —
            we provision a guided trial when approved.
          </p>
        </MarketingReveal>

        <MarketingRevealStagger className="mt-14 grid gap-6 sm:grid-cols-3 sm:items-stretch">
          {PLANS.map((p) => (
            <MarketingRevealItem
              key={p.id}
              className={
                p.featured
                  ? 'relative z-[1] flex flex-col bg-[var(--lcm-primary,#2563eb)] p-8 text-white shadow-[0_24px_50px_-20px_rgba(37,99,235,0.65)] transition-transform duration-300 hover:-translate-y-1 sm:-mt-4 sm:mb-0 sm:pb-10 sm:pt-10'
                  : 'flex flex-col border border-[var(--lcm-border,#e2e8f0)] bg-white p-8 transition-transform duration-300 hover:-translate-y-1 hover:border-[var(--lcm-primary,#2563eb)]/50'
              }
            >
              {p.featured ? (
                <span className="absolute -top-3 left-1/2 -translate-x-1/2 bg-[var(--lcm-danger,#dc2626)] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-white">
                  Popular
                </span>
              ) : null}

              <div
                className={`text-sm font-bold uppercase tracking-[0.16em] ${
                  p.featured ? 'text-blue-100' : 'text-[var(--lcm-primary,#2563eb)]'
                }`}
              >
                {p.name}
              </div>

              <div className="mt-5 flex items-end gap-2">
                <span
                  className={`text-5xl font-bold tabular-nums tracking-tight sm:text-6xl ${
                    p.featured ? 'text-white' : 'text-slate-900'
                  }`}
                >
                  {p.seats}
                </span>
                <span
                  className={`mb-2 text-sm font-semibold ${
                    p.featured ? 'text-red-200' : 'text-[var(--lcm-danger,#dc2626)]'
                  }`}
                >
                  / seats
                </span>
              </div>
              <p
                className={`mt-1 text-xs font-medium uppercase tracking-wide ${
                  p.featured ? 'text-blue-100' : 'text-slate-500'
                }`}
              >
                Request demo for pricing
              </p>

              <ul className="mt-8 flex-1 space-y-3">
                {p.features.map((f) => (
                  <li key={f} className="flex gap-2.5 text-sm">
                    <span
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center ${
                        p.featured
                          ? 'bg-white text-[var(--lcm-primary,#2563eb)]'
                          : 'bg-[var(--lcm-primary,#2563eb)] text-white'
                      }`}
                      aria-hidden
                    >
                      <FaIcon icon="check" className="text-[10px]" />
                    </span>
                    <span className={p.featured ? 'text-blue-50' : 'text-slate-700'}>{f}</span>
                  </li>
                ))}
              </ul>

              <Link
                to={`/request-demo?plan=${p.id}`}
                className={
                  p.featured
                    ? 'mt-8 block bg-white px-4 py-3.5 text-center text-sm font-bold text-[var(--lcm-primary,#2563eb)] transition-colors hover:bg-blue-50'
                    : 'mt-8 block border-2 border-[var(--lcm-primary,#2563eb)] bg-white px-4 py-3.5 text-center text-sm font-bold text-[var(--lcm-primary,#2563eb)] transition-colors hover:bg-[var(--lcm-primary,#2563eb)] hover:text-white'
                }
              >
                Request demo
              </Link>
            </MarketingRevealItem>
          ))}
        </MarketingRevealStagger>
      </div>
    </section>
  )
}
