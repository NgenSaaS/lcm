import { Link } from 'react-router'
import { FaIcon } from '../ui/FaIcon'
import {
  MARKETING_PLANS,
  MARKETING_PRICING_MATRIX,
  MARKETING_PRICING_NOTE,
  formatMarketingPriceInr,
} from '../../config/marketingPricing'
import {
  MARKETING_CTA_CONTACT_SALES,
  MARKETING_CTA_PRIMARY,
  MARKETING_PRICING_FOOTNOTES,
} from '../../config/marketingCopy'
import { MarketingReveal, MarketingRevealItem, MarketingRevealStagger } from './MarketingReveal'
import { trackCtaClick } from '../../utils/marketingAnalytics'

/**
 * Seat tiers with provisional Starting at ₹ list prices.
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
            Built for <strong className="font-semibold text-slate-800">5–50 seat</strong> freight sales
            desks. Enterprise tier available for larger teams.
          </p>
          <p className="mt-2 text-sm text-slate-600 sm:text-base">
            Starting list prices per seat. Schedule a free demo to confirm commercial terms — we
            provision a 14-day guided trial when approved, usually within one business day.
          </p>
        </MarketingReveal>

        <MarketingRevealStagger className="mt-14 grid gap-6 sm:grid-cols-3 sm:items-stretch">
          {MARKETING_PLANS.map((p) => (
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
              {p.audience ? (
                <p className={`mt-1 text-xs ${p.featured ? 'text-blue-100/90' : 'text-slate-500'}`}>
                  {p.audience}
                </p>
              ) : null}

              <div className="mt-5">
                <div className="flex items-baseline gap-2">
                  <span
                    className={`text-sm font-semibold ${
                      p.featured ? 'text-blue-100' : 'text-slate-500'
                    }`}
                  >
                    Starting at
                  </span>
                  <span
                    className={`text-4xl font-bold tabular-nums tracking-tight sm:text-5xl ${
                      p.featured ? 'text-white' : 'text-slate-900'
                    }`}
                  >
                    {formatMarketingPriceInr(p.fromPriceInr)}
                  </span>
                </div>
                <p
                  className={`mt-1 text-xs font-medium ${
                    p.featured ? 'text-blue-100' : 'text-slate-500'
                  }`}
                >
                  {MARKETING_PRICING_NOTE}
                </p>
                <p
                  className={`mt-2 text-sm font-semibold ${
                    p.featured ? 'text-red-200' : 'text-[var(--lcm-danger,#dc2626)]'
                  }`}
                >
                  {p.seats} seats included
                </p>
              </div>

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
                onClick={() => trackCtaClick(MARKETING_CTA_PRIMARY, `pricing_${p.id}`)}
                className={
                  p.featured
                    ? 'mt-8 block bg-white px-4 py-3.5 text-center text-sm font-bold text-[var(--lcm-primary,#2563eb)] transition-colors hover:bg-blue-50'
                    : 'mt-8 block border-2 border-[var(--lcm-primary,#2563eb)] bg-white px-4 py-3.5 text-center text-sm font-bold text-[var(--lcm-primary,#2563eb)] transition-colors hover:bg-[var(--lcm-primary,#2563eb)] hover:text-white'
                }
              >
                {MARKETING_CTA_PRIMARY}
              </Link>
              <Link
                to="/contact"
                className={`mt-2 block text-center text-xs font-semibold ${
                  p.featured ? 'text-blue-100 hover:text-white' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {MARKETING_CTA_CONTACT_SALES}
              </Link>
            </MarketingRevealItem>
          ))}
        </MarketingRevealStagger>

        <MarketingReveal className="mt-10">
          <ul className="space-y-1.5 text-xs text-slate-500">
            {MARKETING_PRICING_FOOTNOTES.map((note) => (
              <li key={note} className="flex gap-2">
                <span aria-hidden>·</span>
                {note}
              </li>
            ))}
          </ul>
        </MarketingReveal>

        <MarketingReveal className="mt-16">
          <h3 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
            Compare plans at a glance
          </h3>
          <p className="mt-2 text-sm text-slate-600">
            Same entitlements as the cards above — use this table when sharing with your team.
          </p>
          <div className="mt-6 overflow-x-auto">
            <table className="min-w-[640px] w-full border-collapse text-left text-sm">
              <caption className="sr-only">
                Feature comparison across Starter, Growth, and Enterprise seat tiers
              </caption>
              <thead>
                <tr className="border-b border-[var(--lcm-border,#e2e8f0)] bg-white">
                  <th
                    scope="col"
                    className="sticky left-0 z-10 min-w-[220px] bg-white px-4 py-3 font-semibold text-slate-900"
                  >
                    Feature
                  </th>
                  {MARKETING_PLANS.map((p) => (
                    <th
                      key={p.id}
                      scope="col"
                      className="min-w-[120px] px-4 py-3 text-center font-semibold text-[var(--lcm-primary,#2563eb)]"
                    >
                      {p.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {MARKETING_PRICING_MATRIX.map((row) => (
                  <tr
                    key={row.label}
                    className="border-b border-[var(--lcm-border,#e2e8f0)] bg-white even:bg-[var(--lcm-bg,#f8fafc)]"
                  >
                    <th
                      scope="row"
                      className="sticky left-0 z-10 bg-inherit px-4 py-3 font-medium text-slate-800"
                    >
                      {row.label}
                    </th>
                    {(['starter', 'growth', 'business']).map((planId) => {
                      const cell = row[planId]
                      return (
                        <td key={planId} className="px-4 py-3 text-center text-slate-700">
                          {cell === true ? (
                            <span className="inline-flex items-center justify-center">
                              <FaIcon
                                icon="check"
                                className="text-[var(--lcm-primary,#2563eb)]"
                                aria-label="Included"
                              />
                            </span>
                          ) : cell === false ? (
                            <span className="text-slate-400" aria-label="Not included">
                              —
                            </span>
                          ) : (
                            <span className="font-semibold tabular-nums">{cell}</span>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </MarketingReveal>
      </div>
    </section>
  )
}
