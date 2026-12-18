import { Link } from 'react-router'
import { MARKETING_SERVICE_IMAGES } from '../../config/marketingImages'
import { MARKETING_CTA_PRIMARY } from '../../config/marketingCopy'
import { MarketingReveal, MarketingRevealItem, MarketingRevealStagger } from './MarketingReveal'

const SERVICES = [
  {
    category: 'Capture',
    title: 'Capture RFQ',
    href: '#workspace',
    image: MARKETING_SERVICE_IMAGES[0],
    tone: 'blue',
    blurb: 'Stop reinventing intake — freight-native enquiries with modes and lanes built in.',
  },
  {
    category: 'Quote',
    title: 'Price & quote',
    href: '#workspace',
    image: MARKETING_SERVICE_IMAGES[1],
    tone: 'red',
    blurb: 'Quote lines that match how forwarders sell — multimodal context on every deal.',
  },
  {
    category: 'Collect',
    title: 'Invoice & collect',
    href: '#workspace',
    image: MARKETING_SERVICE_IMAGES[2],
    tone: 'blue',
    blurb: 'Commercial docs and status in one desk — no more lost email attachments.',
  },
  {
    category: 'Portal',
    title: 'Shipper portal',
    href: '/request-demo',
    image: MARKETING_SERVICE_IMAGES[3],
    tone: 'red',
    blurb: 'Impress customers with self-serve tracking and invoices — fewer support tickets.',
  },
]

/**
 * Workflow outcome cards — atmospheric photography + outcome copy.
 */
export function MarketingServicesGrid() {
  return (
    <section id="features" className="bg-white">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-8 sm:py-20">
        <MarketingReveal className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.22em] text-[var(--lcm-danger,#dc2626)]">
              What we deliver
            </p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
              Freight sales workflow
            </h2>
            <p className="mt-3 text-sm text-slate-600 sm:text-base">
              Multimodal commercial CRM for forwarders: enquiry intake, quotation, invoicing, and a
              shipper-facing portal — without turning the product into customs or warehouse software.
            </p>
          </div>
          <Link
            to="/request-demo"
            className="text-sm font-semibold text-[var(--lcm-primary,#2563eb)] hover:underline"
          >
            {MARKETING_CTA_PRIMARY} →
          </Link>
        </MarketingReveal>

        <MarketingRevealStagger as="ul" className="mt-12 grid gap-8 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
          {SERVICES.map((s) => {
            const panelBg =
              s.tone === 'red'
                ? 'bg-[var(--lcm-danger,#dc2626)]'
                : 'bg-[var(--lcm-primary,#2563eb)]'
            const isHash = s.href.startsWith('#')
            return (
              <MarketingRevealItem as="li" key={s.title} className="group flex flex-col pb-2">
                <div className="relative">
                  <div className="aspect-[4/5] overflow-hidden bg-slate-200">
                    <img
                      src={s.image.src}
                      alt={s.image.alt || s.title}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
                    />
                  </div>

                  <div
                    className={`relative z-10 mx-3 -mt-16 px-4 py-5 text-center text-white shadow-[0_12px_28px_-8px_rgba(15,23,42,0.35)] sm:mx-4 sm:px-5 ${panelBg}`}
                  >
                    <p className="text-xs font-medium tracking-wide text-white/75">{s.category}</p>
                    <h3 className="mt-2 text-lg font-bold leading-snug tracking-tight text-white sm:text-xl">
                      {s.title}
                    </h3>
                    <p className="mt-2 text-xs leading-relaxed text-white/85">{s.blurb}</p>
                    {isHash ? (
                      <a
                        href={s.href}
                        className="mt-4 inline-flex items-center justify-center gap-1.5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
                      >
                        See workspace
                        <span className="text-base leading-none" aria-hidden>
                          ↓
                        </span>
                      </a>
                    ) : (
                      <Link
                        to={s.href}
                        className="mt-4 inline-flex items-center justify-center gap-1.5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
                      >
                        {MARKETING_CTA_PRIMARY}
                        <span className="text-base leading-none" aria-hidden>
                          ↗
                        </span>
                      </Link>
                    )}
                  </div>
                </div>
              </MarketingRevealItem>
            )
          })}
        </MarketingRevealStagger>
      </div>
    </section>
  )
}
