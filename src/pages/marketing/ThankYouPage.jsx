import { Link, useSearchParams } from 'react-router'
import { MarketingLayout } from '../../layouts/MarketingLayout'
import { MarketingDocumentMeta } from '../../components/marketing/MarketingDocumentMeta'
import { MARKETING_CALENDAR_URL, MARKETING_CTA_PRIMARY, MARKETING_TRIAL_DAYS } from '../../config/marketingCopy'
import { MARKETING_SEO } from '../../config/marketingSeo'

export function ThankYouPage() {
  const [params] = useSearchParams()
  const type = params.get('type') === 'contact' ? 'contact' : 'demo'
  const isDemo = type === 'demo'

  return (
    <MarketingLayout>
      <MarketingDocumentMeta
        title={isDemo ? MARKETING_SEO.requestDemo.title : MARKETING_SEO.contact.title}
        description="Thank you — we received your submission and will follow up soon."
      />
      <div className="mx-auto max-w-lg px-4 py-16 sm:px-8">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--lcm-primary,#2563eb)]">
          Thank you
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900">
          {isDemo ? 'Demo request received' : 'Message received'}
        </h1>
        <p className="mt-4 text-sm leading-relaxed text-slate-600">
          {isDemo ? (
            <>
              We usually review demo requests within <strong>one business day</strong>. When
              approved, you receive a <strong>{MARKETING_TRIAL_DAYS}-day</strong> guided sandbox with
              credentials by email.
            </>
          ) : (
            <>
              Our team will follow up by email, usually within <strong>one business day</strong>.
            </>
          )}
        </p>
        <ul className="mt-6 space-y-2 text-sm text-slate-600">
          {isDemo ? (
            <>
              <li>Watch for credentials from our team</li>
              <li>Trial includes full sales pipeline chrome and a header countdown</li>
              <li>Questions? hello@ngensaas.shop</li>
            </>
          ) : (
            <>
              <li>For a guided trial, you can also schedule a demo</li>
              <li>We never ask for passwords via public forms</li>
            </>
          )}
        </ul>
        {MARKETING_CALENDAR_URL ? (
          <a
            href={MARKETING_CALENDAR_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-6 inline-block bg-[var(--lcm-primary,#2563eb)] px-5 py-3 text-sm font-bold text-white hover:bg-[var(--lcm-primary-hover,#1d4ed8)]"
          >
            Book a time on our calendar
          </a>
        ) : null}
        <div className="mt-8 flex flex-wrap gap-3 text-sm">
          <Link to="/#security" className="font-semibold text-[var(--lcm-primary,#2563eb)] underline">
            Security
          </Link>
          <Link to="/#resources" className="font-semibold text-[var(--lcm-primary,#2563eb)] underline">
            Resources
          </Link>
          <Link to="/#faq" className="font-semibold text-[var(--lcm-primary,#2563eb)] underline">
            FAQ
          </Link>
        </div>
        <Link to="/" className="mt-8 inline-block text-sm font-semibold text-slate-600 hover:text-slate-900">
          ← Back to home
        </Link>
        {!isDemo ? (
          <Link
            to="/request-demo"
            className="ml-4 inline-block text-sm font-bold text-[var(--lcm-primary,#2563eb)] underline"
          >
            {MARKETING_CTA_PRIMARY}
          </Link>
        ) : null}
      </div>
    </MarketingLayout>
  )
}
