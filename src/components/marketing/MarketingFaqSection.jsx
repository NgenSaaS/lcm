import { useState } from 'react'
import { FaIcon } from '../ui/FaIcon'
import { MARKETING_FAQS } from '../../config/marketingFaq'
import { trackFaqExpand } from '../../utils/marketingAnalytics'
import { MarketingReveal, MarketingRevealItem, MarketingRevealStagger } from './MarketingReveal'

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
          {MARKETING_FAQS.map((item, i) => {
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
                  onClick={() => {
                    const next = isOpen ? -1 : i
                    setOpen(next)
                    if (next >= 0) trackFaqExpand(item.q)
                  }}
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
