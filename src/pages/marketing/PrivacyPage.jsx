import { Link } from 'react-router'
import { MarketingLayout } from '../../layouts/MarketingLayout'
import { MarketingDocumentMeta } from '../../components/marketing/MarketingDocumentMeta'
import { MARKETING_CONTACT } from '../../config/marketingContact'
import { MARKETING_SEO } from '../../config/marketingSeo'
import { useMarketingBrand } from '../../hooks/useMarketingBrand'

/**
 * Public Privacy Policy — counsel draft adapted for NgenSaaS marketing + CRM.
 */
export function PrivacyPage() {
  const { name } = useMarketingBrand()
  const brand = name || MARKETING_CONTACT.company

  return (
    <MarketingLayout>
      <MarketingDocumentMeta
        title={MARKETING_SEO.privacy.title}
        description={MARKETING_SEO.privacy.description}
      />
      <article className="mx-auto max-w-2xl px-4 py-14 sm:px-8">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--lcm-primary,#1E90FF)]">
          Legal
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900">
          Privacy Policy
        </h1>
        <p className="mt-3 text-xs font-medium text-amber-800">
          Counsel draft — not legal advice. Localize for your launch jurisdiction before treating
          this as final.
        </p>

        <div className="mt-8 space-y-8 text-sm leading-relaxed text-slate-600">
          <section>
            <h2 className="text-base font-bold text-slate-900">Who we are</h2>
            <p className="mt-2">
              {brand} (“we”, “us”) operates a B2B SaaS freight sales CRM and the public marketing site
              at ngensaas.shop. This policy covers marketing forms, cookies on the marketing site,
              and customer workspace data in the product.
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-slate-900">Data we process</h2>
            <ul className="mt-2 list-disc space-y-1.5 pl-5">
              <li>
                Marketing forms: company name, contact name, work email, phone (optional), message,
                and optional RFP/proposal uploads on demo requests
              </li>
              <li>Account and profile data (name, email, role) for provisioned workspaces</li>
              <li>
                CRM content customers enter (clients, enquiries, quotations, invoices, shipments,
                uploads)
              </li>
              <li>Technical logs (IP, user agent, request metadata); optional error monitoring</li>
              <li>
                Optional analytics cookies on the marketing site (only after consent) if Google
                Analytics is enabled
              </li>
              <li>Billing data when subscriptions are enabled (via payment processor)</li>
            </ul>
          </section>

          <section>
            <h2 className="text-base font-bold text-slate-900">Purposes</h2>
            <p className="mt-2">
              Respond to demo and contact requests; provision and operate trial or paid workspaces;
              secure, support, and improve the Service; measure marketing-site usage when you
              accept analytics cookies; comply with law; and prevent abuse.
            </p>
            <p className="mt-2">
              Demo and contact submissions are reviewed manually by platform staff. Do not include
              passwords, API keys, or other secrets in free-text fields or uploads.
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-slate-900">Cookies</h2>
            <p className="mt-2">
              Essential cookies keep the site and authenticated product sessions working. Optional
              analytics cookies load only after you choose Accept on the cookie banner. You can
              Reject analytics cookies; the site will still function. Clear site data or change
              browsers to reset a prior choice.
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-slate-900">Retention</h2>
            <p className="mt-2">
              Marketing form submissions are retained long enough to follow up and provision trials.
              CRM workspace data is retained for the life of the subscription plus a short
              post-termination window sufficient for export, subject to the customer agreement.
              Customers may request export or scheduled deletion via product Settings where
              available.
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-slate-900">RFP and proposal uploads</h2>
            <p className="mt-2">
              Demo request forms may accept PDF, DOC, DOCX, or XLSX attachments (up to 10MB). These
              files are stored securely and reviewed only by authorized staff to prepare your
              sandbox. Do not upload passwords, API keys, or data you are not permitted to share.
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-slate-900">Subprocessors</h2>
            <p className="mt-2">
              We use infrastructure and service providers to host the product, deliver email, and
              (when you accept analytics cookies) measure marketing-site usage. Typical categories
              include cloud hosting, transactional email, and optional Google Analytics. A current
              list is available on request at {MARKETING_CONTACT.email}.
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-slate-900">Data location</h2>
            <p className="mt-2">
              Customer workspace data is hosted in India unless otherwise agreed in writing for
              Enterprise customers. Marketing form submissions are processed on the same platform
              stack.
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-slate-900">Deletion requests</h2>
            <p className="mt-2">
              You may request deletion of personal data we hold about you, subject to legal retention
              requirements. Workspace administrators can request tenant data export or scheduled
              deletion via product Settings where available, or by emailing {MARKETING_CONTACT.email}.
              We respond to verified requests within a reasonable timeframe.
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-slate-900">Your rights</h2>
            <p className="mt-2">
              Depending on applicable law (including GDPR/CCPA where relevant), you may request
              access, correction, export, or deletion of personal data we hold about you. Enterprise
              customers may request export or deletion of tenant data subject to their agreement.
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-slate-900">Contact</h2>
            <p className="mt-2">
              Privacy questions:{' '}
              <a
                className="font-semibold text-[var(--lcm-primary,#1E90FF)] hover:underline"
                href={`mailto:${MARKETING_CONTACT.email}`}
              >
                {MARKETING_CONTACT.email}
              </a>
              . {MARKETING_CONTACT.address}.
            </p>
          </section>
        </div>

        <Link
          to="/"
          className="mt-10 inline-block text-sm font-semibold text-[var(--lcm-primary,#1E90FF)] hover:underline"
        >
          Back to home
        </Link>
      </article>
    </MarketingLayout>
  )
}
