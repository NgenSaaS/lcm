import { Link, Navigate, useParams } from 'react-router'
import { FaIcon } from '../../components/ui/FaIcon'
import { MarketingLayout } from '../../layouts/MarketingLayout'
import { MarketingDocumentMeta } from '../../components/marketing/MarketingDocumentMeta'
import { getMarketingResource } from '../../config/marketingResources'
import { MARKETING_CTA_PRIMARY } from '../../config/marketingCopy'
import { useAppBranding } from '../../hooks/useAppBranding'
import { trackCtaClick, trackResourceDownload } from '../../utils/marketingAnalytics'

/**
 * Themed in-app resource document — content shared with downloadable PDFs.
 */
export function MarketingResourcePage() {
  const { slug } = useParams()
  const { name } = useAppBranding()

  if (slug === 'cost-optimization') {
    return <Navigate to="/resources/freight-cost-optimization" replace />
  }
  const doc = getMarketingResource(slug)

  if (!doc) {
    return <Navigate to="/" replace />
  }

  const accent =
    doc.accent === 'danger' ? 'var(--lcm-danger,#dc2626)' : 'var(--lcm-primary,#2563eb)'

  return (
    <MarketingLayout>
      <MarketingDocumentMeta
        title={`${doc.title} — ${name}`}
        description={doc.abstract}
      />
      <article className="mx-auto max-w-3xl px-4 py-14 sm:px-8">
        <div className="flex h-1.5 w-full" aria-hidden>
          <div className="h-full w-1/2 bg-[var(--lcm-danger,#dc2626)]" />
          <div className="h-full w-1/2 bg-[var(--lcm-primary,#2563eb)]" />
        </div>

        <div className="mt-8 flex items-start gap-4">
          <span
            className="flex h-12 w-12 shrink-0 items-center justify-center text-white"
            style={{ background: accent }}
            aria-hidden
          >
            <FaIcon icon={doc.icon} className="text-lg" />
          </span>
          <div>
            <p
              className="text-xs font-bold uppercase tracking-[0.22em]"
              style={{ color: accent }}
            >
              Resource
            </p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
              {doc.title}
            </h1>
            <p className="mt-2 text-sm font-medium text-slate-500">{doc.subtitle}</p>
          </div>
        </div>

        <p className="mt-6 border-l-4 border-[var(--lcm-primary,#2563eb)] bg-[var(--lcm-bg,#f8fafc)] px-5 py-4 text-sm leading-relaxed text-slate-700">
          {doc.abstract}
        </p>

        <div className="mt-6 flex flex-wrap gap-2">
          <a
            href={doc.pdfHref}
            download
            onClick={() => trackResourceDownload(doc.slug)}
            className="inline-flex items-center gap-2 bg-[var(--lcm-danger,#dc2626)] px-4 py-2.5 text-sm font-bold text-white hover:bg-[var(--lcm-danger-hover,#b91c1c)]"
          >
            <FaIcon icon="download" />
            Download PDF
          </a>
          <Link
            to="/#resources"
            className="inline-flex items-center gap-2 border border-[var(--lcm-border,#e2e8f0)] px-4 py-2.5 text-sm font-bold text-slate-800 hover:bg-slate-50"
          >
            All resources
          </Link>
        </div>

        <div className="mt-12 space-y-10">
          {doc.sections.map((section) => (
            <section key={section.heading}>
              <h2 className="text-xl font-bold tracking-tight text-slate-900">
                {section.heading}
              </h2>
              <div className="mt-2 h-0.5 w-12" style={{ background: accent }} aria-hidden />
              {section.body?.map((p) => (
                <p key={p} className="mt-3 text-sm leading-relaxed text-slate-600">
                  {p}
                </p>
              ))}
              {section.bullets?.length ? (
                <ul className="mt-3 space-y-2 text-sm text-slate-600">
                  {section.bullets.map((b) => (
                    <li key={b} className="flex gap-2">
                      <span style={{ color: accent }} aria-hidden>
                        —
                      </span>
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}
        </div>

        <div className="mt-14 border border-[var(--lcm-border,#e2e8f0)] bg-slate-950 p-6 text-white">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--lcm-primary,#60a5fa)]">
            Next step
          </p>
          <p className="mt-2 text-sm text-slate-300">
            Ready to see the workspace? Schedule a free demo — we provision sandboxes after review.
          </p>
          <Link
            to="/request-demo"
            onClick={() => trackCtaClick(MARKETING_CTA_PRIMARY, `resource_${doc.slug}`)}
            className="mt-4 inline-block bg-[var(--lcm-primary,#2563eb)] px-4 py-2.5 text-sm font-bold text-white hover:bg-[var(--lcm-primary-hover,#1d4ed8)]"
          >
            {MARKETING_CTA_PRIMARY}
          </Link>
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
