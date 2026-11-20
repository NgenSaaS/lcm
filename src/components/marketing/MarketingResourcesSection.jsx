import { Link } from 'react-router'
import { FaIcon } from '../ui/FaIcon'
import { MARKETING_RESOURCES } from '../../config/marketingResources'
import { MarketingReveal, MarketingRevealItem, MarketingRevealStagger } from './MarketingReveal'
import { trackResourceDownload } from '../../utils/marketingAnalytics'

/**
 * Landing resources grid — read online + download PDF for each document.
 */
export function MarketingResourcesSection() {
  return (
    <section id="resources" className="border-t border-[var(--lcm-border,#e2e8f0)] bg-[var(--lcm-bg,#f8fafc)]">
      <div className="mx-auto max-w-[1360px] px-4 py-14 sm:px-8 sm:py-16">
        <MarketingReveal className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-[var(--lcm-primary,#2563eb)]">
            Resources
          </p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Industry-standard documents
          </h2>
          <p className="mt-3 text-sm text-slate-600 sm:text-base">
            Brochure, use cases, security posture, and cost conservation guides — themed for
            NgenSaaS and available to read online or download as PDF.
          </p>
        </MarketingReveal>

        <MarketingRevealStagger className="mt-12 grid gap-5 sm:grid-cols-2">
          {MARKETING_RESOURCES.map((doc) => {
            const accent =
              doc.accent === 'danger'
                ? 'var(--lcm-danger,#dc2626)'
                : 'var(--lcm-primary,#2563eb)'
            return (
              <MarketingRevealItem
                key={doc.slug}
                className="flex flex-col border border-[var(--lcm-border,#e2e8f0)] bg-white p-6"
                style={{ borderTopWidth: 3, borderTopColor: accent }}
              >
                <div className="flex items-start gap-4">
                  <span
                    className="flex h-11 w-11 shrink-0 items-center justify-center text-white"
                    style={{ background: accent }}
                    aria-hidden
                  >
                    <FaIcon icon={doc.icon} />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-lg font-bold tracking-tight text-slate-900">{doc.title}</h3>
                    <p className="mt-1 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
                      {doc.subtitle}
                    </p>
                  </div>
                </div>
                <p className="mt-4 flex-1 text-sm leading-relaxed text-slate-600">{doc.abstract}</p>
                <div className="mt-6 flex flex-wrap gap-2">
                  <Link
                    to={`/resources/${doc.slug}`}
                    className="bg-[var(--lcm-primary,#2563eb)] px-4 py-2.5 text-sm font-bold text-white hover:bg-[var(--lcm-primary-hover,#1d4ed8)]"
                  >
                    Read online
                  </Link>
                  <a
                    href={doc.pdfHref}
                    download
                    onClick={() => trackResourceDownload(doc.slug)}
                    className="border border-[var(--lcm-border,#e2e8f0)] bg-white px-4 py-2.5 text-sm font-bold text-slate-800 hover:border-[var(--lcm-danger,#dc2626)] hover:text-[var(--lcm-danger,#dc2626)]"
                  >
                    Download PDF
                  </a>
                </div>
              </MarketingRevealItem>
            )
          })}
        </MarketingRevealStagger>
      </div>
    </section>
  )
}
