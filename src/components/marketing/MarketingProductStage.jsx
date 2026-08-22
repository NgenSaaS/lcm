import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useReducedMotion, motion, AnimatePresence } from 'framer-motion'
import { FaIcon } from '../ui/FaIcon'
import { MARKETING_ABOUT_IMAGE, MARKETING_PRODUCT_SHOTS } from '../../config/marketingImages'
import { MarketingReveal } from './MarketingReveal'
import { useMarketingBrand } from '../../hooks/useMarketingBrand'

const SLIDES = [
  {
    id: 'enquiries',
    label: 'Enquiries',
    columns: ['ID', 'Client', 'Mode', 'Status'],
    rows: [
      { cells: ['ENQ-1042', 'Coastal Imports', 'Ocean', null], status: 'Quoted', tone: 'primary' },
      { cells: ['ENQ-1041', 'Skybridge Pharma', 'Air', null], status: 'In progress', tone: 'warn' },
      { cells: ['ENQ-1038', 'Deccan Autoparts', 'Road', null], status: 'New', tone: 'muted' },
    ],
  },
  {
    id: 'quotations',
    label: 'Quotations',
    columns: ['ID', 'Client', 'Amount', 'Status'],
    rows: [
      { cells: ['QT-882', 'Coastal Imports', '₹ 4.2L', null], status: 'Sent', tone: 'primary' },
      { cells: ['QT-879', 'Skybridge Pharma', '₹ 1.8L', null], status: 'Draft', tone: 'muted' },
      { cells: ['QT-871', 'Deccan Autoparts', '₹ 96k', null], status: 'Accepted', tone: 'ok' },
    ],
  },
  {
    id: 'invoices',
    label: 'Invoices',
    columns: ['ID', 'Client', 'Due', 'Status'],
    rows: [
      { cells: ['INV-441', 'Coastal Imports', '18 Aug', null], status: 'Paid', tone: 'ok' },
      { cells: ['INV-438', 'Skybridge Pharma', '22 Aug', null], status: 'Sent', tone: 'primary' },
      { cells: ['INV-430', 'Deccan Autoparts', '05 Sep', null], status: 'Overdue', tone: 'warn' },
    ],
  },
  {
    id: 'clients',
    label: 'Clients',
    columns: ['Client', 'Contact', 'Lane', 'Status'],
    rows: [
      { cells: ['Coastal Imports', 'Priya N.', 'IN→SG', null], status: 'Active', tone: 'ok' },
      { cells: ['Skybridge Pharma', 'James K.', 'IN→EU', null], status: 'Active', tone: 'ok' },
      { cells: ['Deccan Autoparts', 'Arun M.', 'IN→AE', null], status: 'Prospect', tone: 'muted' },
    ],
  },
  {
    id: 'portal',
    label: 'Portal',
    columns: ['Shipment', 'Mode', 'ETA', 'Status'],
    rows: [
      { cells: ['SH-2201', 'Ocean', '24 Aug', null], status: 'In transit', tone: 'primary' },
      { cells: ['SH-2194', 'Air', '12 Aug', null], status: 'Delivered', tone: 'ok' },
      { cells: ['SH-2188', 'Road', '19 Aug', null], status: 'Booked', tone: 'muted' },
    ],
  },
]

const BULLETS = [
  { icon: 'file-invoice-dollar', text: 'Same quote status for sales and pricing' },
  { icon: 'plane', text: 'Air, ocean, and road in one pipeline' },
  { icon: 'users', text: 'Shippers see portal updates without email chains' },
  { icon: 'table-cells-large', text: 'Isolated company workspaces' },
  { icon: 'clipboard-check', text: 'Audit trail on commercial activity' },
  { icon: 'shield-halved', text: 'Sales desk first — not a warehouse suite' },
]

function StatusPill({ tone, children }) {
  const cls =
    tone === 'primary'
      ? 'bg-[var(--lcm-primary,#2563eb)]/10 text-[var(--lcm-primary,#2563eb)]'
      : tone === 'warn'
        ? 'bg-amber-50 text-amber-800'
        : tone === 'ok'
          ? 'bg-emerald-50 text-emerald-800'
          : 'bg-slate-100 text-slate-700'
  return <span className={`px-2 py-0.5 text-xs font-semibold ${cls}`}>{children}</span>
}

function SlideTable({ slide }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[26rem] text-left text-sm">
        <thead>
          <tr className="border-b border-[var(--lcm-border,#e2e8f0)] text-xs uppercase tracking-wide text-slate-500">
            {slide.columns.map((col) => (
              <th key={col} className="py-2 font-semibold">
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {slide.rows.map((r, i) => (
            <tr
              key={`${slide.id}-${i}`}
              className="border-b border-[var(--lcm-border,#e2e8f0)] hover:bg-slate-50"
            >
              {r.cells.map((cell, ci) => {
                const isLast = ci === r.cells.length - 1
                if (isLast) {
                  return (
                    <td key={ci} className="py-3">
                      <StatusPill tone={r.tone}>{r.status}</StatusPill>
                    </td>
                  )
                }
                const monoId = ci === 0 && slide.id !== 'clients'
                const primary = (slide.id === 'clients' && ci === 0) || ci === 1
                return (
                  <td
                    key={ci}
                    className={`py-3 ${monoId ? 'font-mono text-xs' : ''} ${
                      primary ? 'font-medium text-slate-900' : 'text-slate-600'
                    } ${ci === 2 && (slide.id === 'quotations' || slide.id === 'invoices') ? 'tabular-nums' : ''}`}
                  >
                    {cell}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * About / product split — copy + multi-page workspace slider + UI previews.
 */
export function MarketingProductStage() {
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const reduceMotion = useReducedMotion()
  const { name } = useMarketingBrand()
  const slide = SLIDES[index]
  const count = SLIDES.length

  const go = (next) => {
    setIndex(((next % count) + count) % count)
  }

  useEffect(() => {
    if (reduceMotion || paused) return undefined
    const id = window.setInterval(() => {
      setIndex((i) => (i + 1) % count)
    }, 4500)
    return () => window.clearInterval(id)
  }, [count, paused, reduceMotion])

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
            Browse the same chrome your trial tenant gets — enquiries, quotations, invoices, clients,
            and the shipper portal — as a live preview slider.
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
          <div className="mt-6 hidden gap-2 lg:grid lg:grid-cols-3">
            {MARKETING_PRODUCT_SHOTS.map((shot) => (
              <img
                key={shot.id}
                src={shot.src}
                alt={shot.alt}
                loading="lazy"
                className="h-20 w-full border border-[var(--lcm-border,#e2e8f0)] object-cover object-top"
              />
            ))}
          </div>
          <img
            src={MARKETING_ABOUT_IMAGE.src}
            alt=""
            loading="lazy"
            className="mt-4 hidden h-28 w-full object-cover lg:block"
          />
          <Link
            to="/request-demo"
            className="mt-8 inline-block bg-[var(--lcm-primary,#2563eb)] px-5 py-3 text-sm font-bold text-white hover:bg-[var(--lcm-primary-hover,#1d4ed8)]"
          >
            Request a demo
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
                {SLIDES.map((t, i) => (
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

            <div className="relative p-4 sm:p-5">
              <p className="sr-only" aria-live="polite">
                Showing {slide.label} listing
              </p>
              <AnimatePresence mode="wait">
                <motion.div
                  key={slide.id}
                  initial={reduceMotion ? false : { opacity: 0, x: 28 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={reduceMotion ? undefined : { opacity: 0, x: -20 }}
                  transition={{ duration: reduceMotion ? 0 : 0.28, ease: [0.22, 1, 0.36, 1] }}
                >
                  <SlideTable slide={slide} />
                </motion.div>
              </AnimatePresence>

              <div className="mt-4 flex items-center justify-between gap-3">
                <button
                  type="button"
                  className="inline-flex h-9 w-9 items-center justify-center border border-[var(--lcm-border,#e2e8f0)] text-slate-700 hover:bg-slate-50"
                  aria-label="Previous page"
                  onClick={() => go(index - 1)}
                >
                  <FaIcon icon="chevron-left" />
                </button>
                <div className="flex items-center gap-1.5" role="group" aria-label="Slide indicators">
                  {SLIDES.map((t, i) => (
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
