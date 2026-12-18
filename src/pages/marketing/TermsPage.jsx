import { Link } from 'react-router'
import { MarketingLayout } from '../../layouts/MarketingLayout'
import { MarketingDocumentMeta } from '../../components/marketing/MarketingDocumentMeta'
import { MARKETING_SEO } from '../../config/marketingSeo'
import { MARKETING_TRIAL_DAYS } from '../../config/marketingCopy'
import { useMarketingBrand } from '../../hooks/useMarketingBrand'

/**
 * SaaS terms — counsel review recommended before treating as final.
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
        <p className="mt-3 text-xs font-medium text-amber-800">
          Counsel review recommended — this is a structured launch draft, not legal advice.
        </p>

        <div className="mt-8 space-y-8 text-sm leading-relaxed text-slate-600">
          <section>
            <h2 className="text-base font-bold text-slate-900">1. Service</h2>
            <p className="mt-2">
              {name} provides a B2B SaaS freight sales CRM and related marketing site. By using
              the marketing site, public forms, or a provisioned workspace you agree to these terms.
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-slate-900">2. Account use</h2>
            <p className="mt-2">
              You are responsible for users you invite and for activity under your credentials. Do
              not upload unlawful content, malware, or confidential third-party data you are not
              authorized to share. Do not attempt to bypass security controls or access other
              tenants’ data.
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-slate-900">3. Trial terms</h2>
            <p className="mt-2">
              Demo and trial workspaces are provisioned at our discretion after review (usually
              within one business day). Approved sandboxes include a {MARKETING_TRIAL_DAYS}-day guided
              trial with a visible countdown. Trial access may be suspended or revoked for abuse,
              policy violations, or expiry without a paid subscription.
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-slate-900">4. Subscription & payment</h2>
            <p className="mt-2">
              Paid plans are subject to a separate order form or commercial agreement. List prices on
              the marketing site are indicative per-seat monthly rates exclusive of applicable taxes
              (GST). Billing frequency, minimum seats, and annual terms are confirmed during sales
              conversations — there is no self-serve checkout on this site yet.
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-slate-900">5. Data ownership</h2>
            <p className="mt-2">
              You retain ownership of business data you enter into your workspace. We process it to
              operate, secure, and support the Service. See our Privacy Policy for retention and
              export.
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-slate-900">6. Availability</h2>
            <p className="mt-2">
              We aim for reliable uptime but do not guarantee uninterrupted service. Maintenance,
              third-party outages, or force majeure may cause downtime. Enterprise customers may
              negotiate SLA terms separately.
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-slate-900">7. Limitation of liability</h2>
            <p className="mt-2">
              To the maximum extent permitted by law, our aggregate liability arising from the
              Service is limited to fees paid by you in the twelve months preceding the claim, or
              INR equivalent for trial-only use. We are not liable for indirect, consequential, or
              lost-profit damages.
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-slate-900">8. Termination</h2>
            <p className="mt-2">
              Either party may terminate per the customer agreement. We may suspend or terminate
              access for breach, non-payment, or trial expiry. Upon termination you may request
              export of your data subject to applicable law and the Privacy Policy.
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-slate-900">9. Governing law</h2>
            <p className="mt-2">
              These terms are governed by the laws of India. Courts in India shall have exclusive
              jurisdiction, subject to mandatory consumer protections where applicable.
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-slate-900">10. Changes</h2>
            <p className="mt-2">
              We may update these terms for the marketing site. Material changes will be posted here
              with an updated effective date. Continued use after changes constitutes acceptance.
            </p>
          </section>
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
