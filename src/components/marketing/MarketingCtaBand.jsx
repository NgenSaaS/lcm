import { Link } from 'react-router'
import { MarketingReveal } from './MarketingReveal'
import {
  MARKETING_CTA_CONTACT,
  MARKETING_CTA_PRIMARY,
  MARKETING_TRIAL_DAYS,
} from '../../config/marketingCopy'
import { trackCtaClick } from '../../utils/marketingAnalytics'

/**
 * Full-bleed CTA band — navy stripe, white primary CTA (dodger text), outline secondary.
 */
export function MarketingCtaBand() {
  return (
    <section className="relative overflow-hidden bg-[var(--lcm-navy,#0B2B5B)]">
      <MarketingReveal className="relative mx-auto flex max-w-6xl flex-col gap-6 px-4 py-14 sm:flex-row sm:items-center sm:justify-between sm:px-8 sm:py-16">
        <div className="max-w-xl text-white">
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-sky-200/90">
            Ready when you are
          </p>
          <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
            Start your {MARKETING_TRIAL_DAYS}-day guided sandbox trial.
          </h2>
          <p className="mt-2 text-sm text-sky-100/85">
            We usually review every request within one business day, then provision a trial workspace
            with a countdown in-app.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            to="/request-demo"
            onClick={() => trackCtaClick(MARKETING_CTA_PRIMARY, 'cta_band')}
            className="bg-white px-5 py-3 text-sm font-bold text-[var(--lcm-primary,#1E90FF)] hover:bg-blue-50"
          >
            {MARKETING_CTA_PRIMARY}
          </Link>
          <Link
            to="/contact"
            className="border border-white/50 bg-transparent px-5 py-3 text-sm font-bold text-white hover:bg-white/10"
          >
            {MARKETING_CTA_CONTACT}
          </Link>
        </div>
      </MarketingReveal>
    </section>
  )
}
