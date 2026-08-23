import { Link } from 'react-router'
import { MarketingLayout } from '../../layouts/MarketingLayout'
import { MarketingDocumentMeta } from '../../components/marketing/MarketingDocumentMeta'
import { MARKETING_SEO } from '../../config/marketingSeo'
import { useMarketingBrand } from '../../hooks/useMarketingBrand'

/**
 * Lightweight terms stub — expand to full ToS later without changing routes.
 */
export function TermsPage() {
  const { name } = useMarketingBrand()
  return (
    <MarketingLayout>
      <MarketingDocumentMeta
        title={MARKETING_SEO.terms.title}
        description={MARKETING_SEO.terms.description}
      />
      <article className="mx-auto max-w-2xl px-4 py-14 sm:px-8">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--lcm-primary,#2563eb)]">
          Legal
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900">Terms of Use</h1>
        <div className="mt-6 space-y-4 text-sm leading-relaxed text-slate-600">
          <p>
            The marketing site and public forms are provided to help you evaluate {name}. Demo and
            trial workspaces are provisioned at our discretion after review (usually within one
            business day).
          </p>
          <p>
            You agree not to upload unlawful content, malware, or confidential third-party data you
            are not authorized to share. Trial access may be revoked for abuse or policy violations.
          </p>
          <p>
            These terms are a short stub for launch; a full agreement will apply when you purchase a
            paid plan.
          </p>
        </div>
        <Link
          to="/"
          className="mt-10 inline-block text-sm font-semibold text-[var(--lcm-primary,#2563eb)] hover:underline"
        >
          ← Back to home
        </Link>
      </article>
    </MarketingLayout>
  )
}
