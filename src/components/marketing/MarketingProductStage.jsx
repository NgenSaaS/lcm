import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useReducedMotion, motion, AnimatePresence } from 'framer-motion'
import { FaIcon } from '../ui/FaIcon'
import { MARKETING_ABOUT_IMAGE, MARKETING_STAGE_SHOTS } from '../../config/marketingImages'
import { MARKETING_CTA_PRIMARY } from '../../config/marketingCopy'
import { MarketingReveal } from './MarketingReveal'
import { MarketingShotImage } from './MarketingShotImage'
import { useMarketingBrand } from '../../hooks/useMarketingBrand'

const BULLETS = [
  { icon: 'file-invoice-dollar', text: 'Same quote status for sales and pricing' },
  { icon: 'plane', text: 'Air, ocean, and road in one pipeline' },
  { icon: 'users', text: 'Shippers see portal updates without email chains' },
  { icon: 'table-cells-large', text: 'Isolated company workspaces' },
  { icon: 'clipboard-check', text: 'Audit trail on commercial activity' },
  { icon: 'shield-halved', text: 'Sales desk first — not a warehouse suite' },
]

/**
 * About / product split — copy + real app screenshot carousel.
 */
export function MarketingProductStage() {
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const reduceMotion = useReducedMotion()
  const { name } = useMarketingBrand()
  const slides = MARKETING_STAGE_SHOTS
  const slide = slides[index] ?? slides[0]
  const count = slides.length

  const go = (next) => {
    setIndex(((next % count) + count) % count)
  }

  useEffect(() => {
    if (reduceMotion || paused || count <= 1) return undefined
    const id = window.setInterval(() => {
      setIndex((i) => (i + 1) % count)
    }, 4500)
    return () => window.clearInterval(id)
  }, [count, paused, reduceMotion])

  if (!slide) return null

  return (
    <section
      className="border-y border-[var(--lcm-border,#e2e8f0)] bg-[var(--lcm-bg,#f8fafc)]"
      aria-label="Product preview"
      id="workspace"
    >
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-8 sm:py-20 lg:grid-cols-12 lg:items-center">
        <MarketingReveal className="lg:col-span-4">
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-[var(--lcm-danger,#dc2626)]">
            Product
          </p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            See the workspace
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base">
            Real screenshots from the freight sales desk — enquiries, quotations, invoices, clients,
            and the shipper portal (demo data).
          </p>
          <ul className="mt-6 space-y-3">
            {BULLETS.map((b) => (
              <li key={b.text} className="flex gap-3 text-sm text-slate-800">
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center bg-[var(--lcm-primary,#2563eb)] text-white"
                  aria-hidden
                >
                  <FaIcon icon={b.icon} className="text-xs" />
                </span>
                <span className="pt-1.5 font-medium">{b.text}</span>
              </li>
            ))}
          </ul>
          <div className="mt-8 hidden overflow-hidden lg:block">
            <MarketingShotImage
              shot={MARKETING_ABOUT_IMAGE}
              className="h-36 w-full object-cover object-top"
            />
          </div>
          <Link
            to="/request-demo"
            className="mt-8 inline-block bg-[var(--lcm-primary,#2563eb)] px-5 py-3 text-sm font-bold text-white hover:bg-[var(--lcm-primary-hover,#1d4ed8)]"
          >
            {MARKETING_CTA_PRIMARY}
          </Link>
        </MarketingReveal>

        <MarketingReveal delay={0.12} className="lg:col-span-8">
          <div
            className="overflow-hidden border border-[var(--lcm-border,#e2e8f0)] bg-white shadow-[0_24px_60px_-28px_rgba(15,23,42,0.4)]"
            aria-roledescription="carousel"
            aria-label="Workspace page preview"
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
            onFocusCapture={() => setPaused(true)}
            onBlurCapture={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setPaused(false)
            }}
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--lcm-border,#e2e8f0)] bg-slate-900 px-3 py-2.5 sm:px-4">
              <div className="flex min-w-0 items-center gap-2">
                <span className="h-2 w-2 shrink-0 bg-[var(--lcm-danger,#dc2626)]" aria-hidden />
                <span className="h-2 w-2 shrink-0 bg-amber-400" aria-hidden />
                <span className="h-2 w-2 shrink-0 bg-emerald-400" aria-hidden />
                <span className="ml-1 truncate text-xs font-medium text-slate-300 sm:ml-2">
                  {name}
                </span>
              </div>
              <div
                className="flex max-w-[65%] flex-wrap justify-end gap-0.5"
                role="tablist"
                aria-label="Preview pages"
              >
                {slides.map((t, i) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={index === i}
                    className={`px-2 py-1 text-[0.65rem] font-semibold transition-colors sm:px-2.5 sm:text-xs ${
                      index === i
                        ? 'bg-white text-slate-900'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                    onClick={() => setIndex(i)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="relative bg-slate-100">
              <p className="sr-only" aria-live="polite">
                Showing {slide.label} screen
              </p>
              <AnimatePresence mode="wait">
                <motion.div
                  key={slide.id}
                  initial={reduceMotion ? false : { opacity: 0, x: 28 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={reduceMotion ? undefined : { opacity: 0, x: -20 }}
                  transition={{ duration: reduceMotion ? 0 : 0.28, ease: [0.22, 1, 0.36, 1] }}
                >
                  <MarketingShotImage shot={slide} loading="lazy" />
                </motion.div>
              </AnimatePresence>

              <div className="flex items-center justify-between gap-3 border-t border-[var(--lcm-border,#e2e8f0)] bg-white px-4 py-3">
                <button
                  type="button"
                  className="inline-flex h-9 w-9 items-center justify-center border border-[var(--lcm-border,#e2e8f0)] text-slate-700 hover:bg-slate-50"
                  aria-label="Previous page"
                  onClick={() => go(index - 1)}
                >
                  <FaIcon icon="chevron-left" />
                </button>
                <div className="flex items-center gap-1.5" role="group" aria-label="Slide indicators">
                  {slides.map((t, i) => (
                    <button
                      key={t.id}
                      type="button"
                      aria-label={`Go to ${t.label}`}
                      aria-current={index === i ? 'true' : undefined}
                      className={`h-2 transition-all ${
                        index === i
                          ? 'w-6 bg-[var(--lcm-primary,#2563eb)]'
                          : 'w-2 bg-slate-300 hover:bg-slate-400'
                      }`}
                      onClick={() => setIndex(i)}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  className="inline-flex h-9 w-9 items-center justify-center border border-[var(--lcm-border,#e2e8f0)] text-slate-700 hover:bg-slate-50"
                  aria-label="Next page"
                  onClick={() => go(index + 1)}
                >
                  <FaIcon icon="chevron-right" />
                </button>
              </div>
            </div>
          </div>
        </MarketingReveal>
      </div>
    </section>
  )
}
