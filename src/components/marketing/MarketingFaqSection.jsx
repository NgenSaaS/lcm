import { useState } from 'react'
import { FaIcon } from '../ui/FaIcon'
import { MARKETING_BRAND_NAME } from '../../config/marketingContact'
import { MarketingReveal, MarketingRevealItem, MarketingRevealStagger } from './MarketingReveal'

const FAQS = [
  {
    q: 'How long is a guided trial?',
    a: 'When we approve a demo request we provision a sandbox tenant with a countdown timer in the app header. Exact duration is confirmed when your trial is approved — it is not an unlimited open registration.',
  },
  {
    q: 'How fast do you review demo requests?',
    a: 'Usually within one business day. You will receive credentials by email when the sandbox is ready.',
  },
  {
    q: 'Can I upload an RFP with my demo request?',
    a: 'Yes. The request-demo form accepts PDF, DOC, DOCX, or XLSX (up to 10MB). Our team reviews attachments manually before provisioning a trial.',
  },
  {
    q: 'Is my data isolated from other companies?',
    a: `Yes. ${MARKETING_BRAND_NAME} is multi-tenant: each forwarder works in a separate workspace. Staff APIs resolve the active tenant so enquiries, quotes, and invoices stay within that company.`,
  },
  {
    q: 'Who is this not for?',
    a: 'NgenSaaS is not a full TMS, WMS, or customs filing suite. If you need warehouse jobs, native EDI/customs filing, or enterprise ERP replacement on day one, start elsewhere — or use us as the sales desk and connect partners later.',
  },
  {
    q: 'Are the list prices final?',
    a: 'Seat tiers show provisional From ₹ list prices per seat per month. Commercial terms are confirmed during the demo conversation — we do not run self-serve checkout from this page yet.',
  },
  {
    q: 'How do we get support during a trial?',
    a: 'After your demo is approved and a sandbox is provisioned, our team shares onboarding guidance with your named contacts. Use the Contact form for pre-sales questions — we reply manually.',
  },
]

/**
 * Dense FAQ — accordion rows, zero radius.
 */
export function MarketingFaqSection() {
  const [open, setOpen] = useState(0)

  return (
    <section id="faq" className="border-t border-[var(--lcm-border,#e2e8f0)] bg-white">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-8 sm:py-20">
        <MarketingReveal className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-[var(--lcm-primary,#2563eb)]">
            FAQ
          </p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Answers before you book a demo
          </h2>
          <p className="mt-3 text-sm text-slate-600 sm:text-base">
            Straight answers about trials, tenancy, and how onboarding works — without marketing
            fluff.
          </p>
        </MarketingReveal>

        <MarketingRevealStagger className="mt-10 space-y-3">
          {FAQS.map((item, i) => {
            const isOpen = open === i
            return (
              <MarketingRevealItem
                key={item.q}
                className="border border-[var(--lcm-border,#e2e8f0)] bg-[var(--lcm-bg,#f8fafc)]"
              >
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? -1 : i)}
                >
                  <span className="text-sm font-bold text-slate-900 sm:text-base">{item.q}</span>
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center ${
                      isOpen
                        ? 'bg-[var(--lcm-danger,#dc2626)] text-white'
                        : 'bg-[var(--lcm-primary,#2563eb)] text-white'
                    }`}
                    aria-hidden
                  >
                    <FaIcon icon={isOpen ? 'xmark' : 'plus'} className="text-xs" />
                  </span>
                </button>
                {isOpen ? (
                  <div className="border-t border-[var(--lcm-border,#e2e8f0)] px-5 py-4 text-sm leading-relaxed text-slate-600">
                    {item.a}
                  </div>
                ) : null}
              </MarketingRevealItem>
            )
          })}
        </MarketingRevealStagger>
      </div>
    </section>
  )
}
