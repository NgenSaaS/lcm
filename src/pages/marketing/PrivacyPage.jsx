import { Link } from 'react-router'
import { MarketingLayout } from '../../layouts/MarketingLayout'
import { MarketingDocumentMeta } from '../../components/marketing/MarketingDocumentMeta'
import { MARKETING_CONTACT } from '../../config/marketingContact'
import { useMarketingBrand } from '../../hooks/useMarketingBrand'

/**
 * Lightweight privacy stub — expand to full policy later without changing routes.
 */
export function PrivacyPage() {
  const { name } = useMarketingBrand()
  return (
    <MarketingLayout>
      <MarketingDocumentMeta
        title={`Privacy — ${name}`}
        description={`How ${name} handles demo requests and contact form submissions.`}
      />
      <article className="mx-auto max-w-2xl px-4 py-14 sm:px-8">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--lcm-primary,#2563eb)]">
          Legal
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900">Privacy</h1>
        <div className="mt-6 space-y-4 text-sm leading-relaxed text-slate-600">
          <p>
            When you submit a demo request or contact form, we collect the company and contact
            details you provide so our team can follow up and, if approved, provision a trial
            workspace.
          </p>
          <p>
            Submissions are reviewed manually by platform staff. Do not include passwords, API keys,
            or other secrets in free-text fields.
          </p>
          <p>
            For questions about your data, email{' '}
            <a
              className="font-semibold text-[var(--lcm-primary,#2563eb)] hover:underline"
              href={`mailto:${MARKETING_CONTACT.email}`}
            >
              {MARKETING_CONTACT.email}
            </a>
            . This page is a summary stub and will be expanded into a full privacy policy.
          </p>
        </div>
        <Link
          to="/"
          className="mt-10 inline-block text-sm font-semibold text-[var(--lcm-primary,#2563eb)] hover:underline"
        >
          Back to home
        </Link>
      </article>
    </MarketingLayout>
  )
}
