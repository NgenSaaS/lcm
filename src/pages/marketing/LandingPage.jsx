import { Link } from 'react-router'
import { motion, useReducedMotion } from 'framer-motion'
import { MarketingLayout } from '../../layouts/MarketingLayout'
import { MarketingServicesGrid } from '../../components/marketing/MarketingServicesGrid'
import { MarketingProductStage } from '../../components/marketing/MarketingProductStage'
import { MarketingStatsStrip } from '../../components/marketing/MarketingStatsStrip'
import { MarketingSecuritySection } from '../../components/marketing/MarketingSecuritySection'
import { MarketingCtaBand } from '../../components/marketing/MarketingCtaBand'
import { MarketingContactSection } from '../../components/marketing/MarketingContactSection'
import { MarketingPricing } from '../../components/marketing/MarketingPricing'
import { MarketingFaqSection } from '../../components/marketing/MarketingFaqSection'
import { MarketingResourcesSection } from '../../components/marketing/MarketingResourcesSection'
import { MarketingDocumentMeta } from '../../components/marketing/MarketingDocumentMeta'
import { MarketingJsonLd } from '../../components/marketing/MarketingJsonLd'
import { MarketingProofBand } from '../../components/marketing/MarketingProofBand'
import { MarketingReveal, MarketingRevealItem, MarketingRevealStagger } from '../../components/marketing/MarketingReveal'
import { MARKETING_HERO } from '../../config/marketingImages'
import { MARKETING_PROOF, MARKETING_BRAND_NAME } from '../../config/marketingContact'
import { MARKETING_SEO } from '../../config/marketingSeo'
import { splitAppNameForSidebar } from '../../services/appBranding'
import { useMarketingBrand } from '../../hooks/useMarketingBrand'
import { trackCtaClick } from '../../utils/marketingAnalytics'

const PROBLEMS = [
  {
    title: 'Spreadsheet versions',
    body: 'No more “final_v7” workbooks. One shared pipeline means everyone trusts the same quote status.',
  },
  {
    title: 'WhatsApp-only pipeline',
    body: 'Deals stay in the company workspace — not on personal phones that leave when a rep leaves.',
  },
  {
    title: 'Generic CRM rebuild',
    body: 'Skip six months of custom objects. Modes, lanes, and quote lines are native to how forwarders sell.',
  },
]

const ADVANTAGES = [
  {
    title: 'vs generic CRM',
    body: 'Stop reinventing quotes. Use one dynamic pipeline for multimodal shipments so every enquiry reflects how forwarders actually work.',
  },
  {
    title: 'vs spreadsheets',
    body: 'Eliminate chasing email attachments. A shared pipeline with an audit trail means everyone sees the latest status without follow-ups.',
  },
  {
    title: 'vs ERP bolt-ons',
    body: 'Impress customers with a self-serve portal — shippers track shipments and invoices online, reducing support tickets. Connect accounting later; do not start in a warehouse suite.',
  },
]

const STEPS = [
  {
    n: '01',
    t: 'Request',
    d: 'Tell us about your company and optionally attach an RFP or proposal (PDF/DOCX/XLSX).',
    points: ['Company + contact details', 'Optional RFP upload', 'NDA acknowledgement'],
  },
  {
    n: '02',
    t: 'Approve',
    d: 'Our team usually reviews within one business day and provisions a sandbox when it is a fit.',
    points: ['Human review', 'Usually 1 business day', 'Credentials emailed once'],
  },
  {
    n: '03',
    t: 'Trial',
    d: 'A countdown in the app header shows remaining trial time; upgrade when you are ready.',
    points: ['Isolated sandbox tenant', 'Full pipeline chrome', 'Sample freight desk data'],
  },
]

/**
 * Cold-visitor landing — NgenSaaS freight sales CRM.
 */
export function LandingPage() {
  const { name } = useMarketingBrand()
  const brand = name || MARKETING_BRAND_NAME
  const { line1, line2 } = splitAppNameForSidebar(brand)
  const reduceMotion = useReducedMotion()

  return (
    <MarketingLayout transparentHeader>
      <MarketingDocumentMeta
        title={MARKETING_SEO.home.title}
        description={MARKETING_SEO.home.description}
      />
      <MarketingJsonLd />

      <section className="relative min-h-[100svh] overflow-hidden">
        <img
          src={MARKETING_HERO.src}
          alt={MARKETING_HERO.alt || 'Freight operations warehouse'}
          width={1920}
          height={1080}
          fetchPriority="high"
          loading="eager"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(105deg, rgba(15,23,42,0.92) 0%, rgba(15,23,42,0.78) 48%, rgba(37,99,235,0.55) 100%)',
          }}
          aria-hidden
        />
        <div className="relative mx-auto flex min-h-[100svh] max-w-6xl flex-col justify-center px-4 py-24 sm:px-8">
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 48, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: reduceMotion ? 0 : 0.85, ease: [0.22, 1, 0.36, 1] }}
          >
            <p className="text-xs font-bold uppercase tracking-[0.28em] text-[var(--lcm-danger,#dc2626)]">
              Freight sales CRM
            </p>
            <p
              className="mt-4 text-4xl font-bold tracking-tight text-white sm:text-5xl md:text-6xl"
              aria-hidden
            >
              <span className="text-[var(--color-va-brand-word-1,#60a5fa)]">{line1}</span>
              {line2 ? (
                <span className="text-[var(--color-va-brand-word-2,#f87171)]"> {line2}</span>
              ) : null}
            </p>
            <div className="mt-4 h-1 w-24 bg-[var(--lcm-danger,#dc2626)]" aria-hidden />
            <h1 className="mt-6 max-w-2xl text-2xl font-semibold leading-snug text-white sm:text-3xl md:text-[2.05rem] md:leading-snug">
              From Inquiry to Invoice: The CRM Built for Freight Forwarders.
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-blue-100/95 sm:text-lg">
              Manage enquiries, quotes, and invoices in one logistics sales workspace — then give
              shippers a self-serve portal.
            </p>
            <div className="mt-10 flex flex-wrap items-center gap-3">
              <Link
                to="/request-demo"
                onClick={() => trackCtaClick('Schedule a Free Demo', 'hero')}
                className="bg-[var(--lcm-primary,#2563eb)] px-6 py-3.5 text-sm font-bold text-white hover:bg-[var(--lcm-primary-hover,#1d4ed8)]"
              >
                Schedule a Free Demo
              </Link>
              <a
                href="#workspace"
                className="border border-white/50 bg-white/10 px-6 py-3.5 text-sm font-bold text-white backdrop-blur-sm hover:bg-white/20"
              >
                See how it works
              </a>
            </div>
          </motion.div>
        </div>
      </section>

      <section id="problems" className="border-b border-[var(--lcm-border,#e2e8f0)] bg-white">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-8 sm:py-16">
          <MarketingReveal>
            <p className="text-xs font-bold uppercase tracking-[0.22em] text-[var(--lcm-danger,#dc2626)]">
              The desk problem
            </p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Why freight sales stalls
            </h2>
          </MarketingReveal>
          <MarketingRevealStagger className="mt-10 grid gap-6 sm:grid-cols-3">
            {PROBLEMS.map((p) => (
              <MarketingRevealItem
                key={p.title}
                className="border border-[var(--lcm-border,#e2e8f0)] border-t-[3px] border-t-[var(--lcm-primary,#2563eb)] bg-[var(--lcm-bg,#f8fafc)] p-5"
              >
                <h3 className="text-sm font-bold uppercase tracking-wide text-slate-900">{p.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{p.body}</p>
              </MarketingRevealItem>
            ))}
          </MarketingRevealStagger>
        </div>
      </section>

      <MarketingProofBand />
      <MarketingServicesGrid />
      <MarketingProductStage />
      <MarketingStatsStrip />
      <MarketingSecuritySection />

      <section id="why-us" className="bg-slate-950 text-white">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-8 sm:py-20">
          <MarketingReveal>
            <p className="text-xs font-bold uppercase tracking-[0.22em] text-[var(--lcm-danger,#dc2626)]">
              Differentiation
            </p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Why {brand}</h2>
            <p className="mt-3 max-w-2xl text-sm text-slate-300 sm:text-base">
              Compared with the tools forwarders already wrestle with — and why a purpose-built
              freight sales workspace wins on day one.
            </p>
          </MarketingReveal>
          <MarketingRevealStagger className="mt-12 grid gap-6 md:grid-cols-3">
            {ADVANTAGES.map((a) => (
              <MarketingRevealItem
                key={a.title}
                className="border border-white/10 border-t-[3px] border-t-[var(--lcm-danger,#dc2626)] bg-slate-900 p-6"
              >
                <h3 className="text-sm font-bold uppercase tracking-wide text-white">{a.title}</h3>
                <p className="mt-3 text-sm leading-relaxed text-slate-300">{a.body}</p>
              </MarketingRevealItem>
            ))}
          </MarketingRevealStagger>
          <MarketingReveal delay={0.15} className="mt-12 border-l-4 border-[var(--lcm-primary,#2563eb)] bg-slate-900/80 px-6 py-5">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--lcm-danger,#f87171)]">
              {MARKETING_PROOF.eyebrow}
            </p>
            <p className="mt-3 text-base font-medium leading-relaxed text-slate-100 sm:text-lg">
              “{MARKETING_PROOF.quote}”
            </p>
            {MARKETING_PROOF.quoteAttrib ? (
              <p className="mt-2 text-sm text-slate-400">— {MARKETING_PROOF.quoteAttrib}</p>
            ) : null}
            <div className="mt-5 flex flex-wrap gap-2">
              {MARKETING_PROOF.chips.map((c) => (
                <span
                  key={c.label}
                  className="border border-white/15 bg-slate-950/60 px-3 py-1.5 text-xs font-semibold text-slate-200"
                >
                  {c.label}
                  <span className="ml-1.5 font-normal text-slate-400">{c.detail}</span>
                </span>
              ))}
            </div>
          </MarketingReveal>
        </div>
      </section>

      <section className="bg-white">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-8 sm:py-20">
          <MarketingReveal>
            <p className="text-xs font-bold uppercase tracking-[0.22em] text-[var(--lcm-primary,#2563eb)]">
              Onboarding
            </p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
              How it works
            </h2>
            <p className="mt-3 max-w-2xl text-sm text-slate-600 sm:text-base">
              Assisted onboarding with optional RFP upload. Demo requests are usually reviewed within{' '}
              <strong className="font-semibold text-slate-800">one business day</strong>, then we
              provision a timed sandbox — not open self-serve signup.
            </p>
          </MarketingReveal>
          <MarketingRevealStagger as="ol" className="mt-12 grid gap-6 sm:grid-cols-3">
            {STEPS.map((s) => (
              <MarketingRevealItem
                as="li"
                key={s.n}
                className="border border-[var(--lcm-border,#e2e8f0)] bg-[var(--lcm-bg,#f8fafc)] p-6"
              >
                <div className="text-5xl font-bold tabular-nums tracking-tight text-[var(--lcm-primary,#2563eb)]/25 sm:text-6xl">
                  {s.n}
                </div>
                <div className="-mt-3 text-lg font-bold text-slate-900">{s.t}</div>
                <div className="mt-2 h-0.5 w-10 bg-[var(--lcm-danger,#dc2626)]" aria-hidden />
                <p className="mt-3 text-sm leading-relaxed text-slate-600">{s.d}</p>
                <ul className="mt-4 space-y-1.5 text-xs font-medium text-slate-500">
                  {s.points.map((p) => (
                    <li key={p} className="flex gap-2">
                      <span className="text-[var(--lcm-primary,#2563eb)]" aria-hidden>
                        —
                      </span>
                      {p}
                    </li>
                  ))}
                </ul>
              </MarketingRevealItem>
            ))}
          </MarketingRevealStagger>
        </div>
      </section>

      <MarketingPricing />
      <MarketingFaqSection />
      <MarketingResourcesSection />
      <MarketingCtaBand />
      <MarketingContactSection />
    </MarketingLayout>
  )
}
