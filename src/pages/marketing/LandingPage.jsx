import { Link } from 'react-router'
import { MarketingLayout } from '../../layouts/MarketingLayout'
import { MarketingContactSection } from '../../components/marketing/MarketingContactSection'
import { MarketingResourcesSection } from '../../components/marketing/MarketingResourcesSection'
import { MarketingDocumentMeta } from '../../components/marketing/MarketingDocumentMeta'
import { MarketingJsonLd } from '../../components/marketing/MarketingJsonLd'
import { MarketingReveal, MarketingRevealItem, MarketingRevealStagger } from '../../components/marketing/MarketingReveal'
import { MARKETING_SEO } from '../../config/marketingSeo'
import { MARKETING_FAQS } from '../../config/marketingFaq'
import { MARKETING_PLANS, MARKETING_PRICING_NOTE, formatMarketingPriceInr } from '../../config/marketingPricing'
import {
  MARKETING_CTA_CONTACT,
  MARKETING_CTA_PRIMARY,
  MARKETING_HERO_COPY,
  MARKETING_PRICING_FOOTNOTES,
  MARKETING_TRIAL_DAYS,
} from '../../config/marketingCopy'
import { trackCtaClick } from '../../utils/marketingAnalytics'

/* Concept A · Editorial — white, thin Inter Tight, square edges, navy / blue / red. */

const WRAP = 'mx-auto max-w-[1360px] px-4 sm:px-8'
const EYEBROW = 'text-sm font-medium uppercase tracking-[0.18em]'
const H2 = 'text-4xl font-extralight leading-[1.08] tracking-[-0.03em] sm:text-5xl'
const BODY = 'text-[#33476B]'
const BTN_PRIMARY =
  'inline-block bg-[var(--lcm-primary,#1E90FF)] px-6 py-4 text-[19px] font-semibold text-white hover:bg-[var(--lcm-primary-hover,#1873CC)]'
const BTN_OUTLINE =
  'inline-block border border-[var(--lcm-navy,#0B2B5B)] px-6 py-4 text-[17px] font-medium text-[var(--lcm-navy,#0B2B5B)] hover:bg-[#F2F6FB]'

/** FAQ in two independent columns, so opening one answer only moves its own column. */
const FAQ_SPLIT = Math.ceil(MARKETING_FAQS.length / 2)
const FAQ_LEFT = MARKETING_FAQS.slice(0, FAQ_SPLIT)
const FAQ_RIGHT = MARKETING_FAQS.slice(FAQ_SPLIT)

const FACTS = [
  { value: '3', label: 'channels captured — e-mail, WhatsApp, SMS' },
  { value: '3', label: 'modes in one pipeline — air, ocean, road' },
  { value: String(MARKETING_TRIAL_DAYS), unit: ' days', label: 'guided sandbox with your own lanes' },
  { value: '1', unit: ' day', label: 'to review your demo request' },
]

const CAPTURE_STEPS = [
  { n: '01', title: 'Message arrives', body: 'E-mail, WhatsApp or SMS from a contact on the client record.', visual: 'channels' },
  { n: '02', title: 'Details extracted', body: 'Route, mode, containers, weight, Incoterms, ready date — each with a confidence score.', visual: 'bars' },
  { n: '03', title: 'Checked', body: 'Duplicates flagged, follow-ups linked to the right enquiry, strangers ignored.', visual: 'dupe' },
  { n: '04', title: 'You approve', body: 'One click turns the draft into a numbered enquiry, assigned to the right sales member.', visual: 'approve' },
]

const WORKFLOW = [
  { n: '01', title: 'Enquiry', body: 'captured or entered, with freight-native fields' },
  { n: '02', title: 'Pricing', body: 'carrier rates and line items by the pricing desk' },
  { n: '03', title: 'Quotation', body: 'branded PDF, approval trail, client portal' },
  { n: '04', title: 'Invoice', body: 'raised from the accepted quote, payment tracked' },
]

const PIPELINE = [
  { stage: 'New', tone: 'new', cards: [['Kaveri Exports', 'MAA → HAM · 2×40HC'], ['Coromandel Agro', 'CJB → BLR · Road'], ['Deccan Pharma', 'HYD → FRA · Air']] },
  { stage: 'Pricing', tone: 'pricing', cards: [['Malabar Spices', 'COK → RTM · LCL'], ['Indus Textiles', 'NSA → NYC · 1×40HC']] },
  { stage: 'Quoted', tone: 'quoted', cards: [['Vega Motors', 'MAA → SIN · Air']] },
  { stage: 'Won', tone: 'won', cards: [['Orbit Retail', 'MUN → JEA · 3×20GP']] },
]

const CARD_TONE = {
  new: 'border-l-[3px] border-l-[var(--lcm-primary,#1E90FF)] bg-white',
  pricing: 'border-l-[3px] border-l-[var(--lcm-navy,#0B2B5B)] bg-white',
  quoted: 'border-l-[3px] border-l-[var(--lcm-danger,#FF1E2A)] bg-white',
  won: 'bg-[var(--lcm-navy,#0B2B5B)] text-white',
}

const CAPABILITIES = [
  { title: 'Multimodal by default', body: 'Air, FCL, LCL and road with the fields each mode needs.', icon: 'M2 16h20M5 16l2-6h10l2 6M9 10V6h6v4' },
  { title: 'Quote-ready lines', body: 'Pricing users add carrier rates; sales send a branded quotation.', icon: 'M4 3h16v18H4zM8 8h8M8 12h8M8 16h5' },
  { title: 'Client portal', body: 'Shippers raise enquiries and track quotes without e-mailing you.', icon: 'M12 4a4 4 0 1 1 0 8a4 4 0 1 1 0-8zM4 21c1-4 4-6 8-6s7 2 8 6' },
  { title: 'Targets and figures', body: 'Monthly targets per person and team, right on the dashboard.', icon: 'M4 19V5M4 19h16M8 15l4-4 3 3 5-6' },
]

const SECURITY = [
  { title: 'Isolated workspaces', body: "Each company's data is separated at the database level." },
  { title: 'Full audit trail', body: 'Who changed what, and when — on every record.' },
  { title: 'People approve', body: 'AI drafts; only people or rules your manager sets approve.' },
  { title: 'Undo for 30 days', body: 'Deleted records can be restored for a month.' },
]

function Icon({ d, className = '', stroke = 'currentColor', width = 1.4 }) {
  return (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={width}>
      <path d={d} />
    </svg>
  )
}

function CaptureVisual({ kind }) {
  if (kind === 'channels') {
    return (
      <div className="flex gap-2" aria-hidden="true">
        {['M3 5h18v14H3zM3 6l9 7 9-7', 'M4 20l1.5-4A8 8 0 1 1 8 18.5L4 20z', 'M6 2h12v20H6zM10 18h4'].map((d) => (
          <span key={d} className="grid h-9 w-9 place-items-center border border-[var(--lcm-navy,#0B2B5B)]">
            <Icon d={d} className="h-[18px] w-[18px]" />
          </span>
        ))}
      </div>
    )
  }
  if (kind === 'bars') {
    return (
      <div className="flex h-9 items-end gap-1" aria-hidden="true">
        <span className="h-3.5 w-2.5 bg-[#E6F4FF]" />
        <span className="h-6 w-2.5 bg-[#9CCBFF]" />
        <span className="h-8 w-2.5 bg-[var(--lcm-primary,#1E90FF)]" />
        <span className="h-9 w-2.5 bg-[var(--lcm-navy,#0B2B5B)]" />
      </div>
    )
  }
  if (kind === 'dupe') {
    return (
      <div className="flex h-9 items-center gap-2" aria-hidden="true">
        <span className="grid h-9 w-9 place-items-center border border-[var(--lcm-danger,#FF1E2A)] text-lg text-[var(--lcm-danger,#FF1E2A)]">=</span>
        <span className="text-sm text-[#5A6B85]">duplicate?</span>
      </div>
    )
  }
  return (
    <div className="flex h-9 items-center gap-2" aria-hidden="true">
      <span className="grid h-9 w-9 place-items-center bg-[var(--lcm-navy,#0B2B5B)]">
        <Icon d="M5 12l5 5 9-10" stroke="#FFFFFF" width={2} className="h-[18px] w-[18px]" />
      </span>
      <span className="text-sm text-[#5A6B85]">ENQ-000044</span>
    </div>
  )
}

/** Hero illustration: a client e-mail becoming an enquiry draft (sample data). */
function HeroLeadVisual() {
  const fields = [
    ['Route', 'Chennai → Hamburg'],
    ['Mode', 'Sea · FCL'],
    ['Containers', '2 × 40HC'],
    ['Incoterms', 'FOB'],
  ]
  return (
    <figure className="m-0 border border-[#DCE4EF] bg-[#F2F6FB] p-6 sm:p-7">
      <figcaption className="mb-4 text-[13px] font-medium uppercase tracking-[0.14em] text-[#5A6B85]">
        Sample data · how a lead arrives
      </figcaption>
      <div className="border border-[#DCE4EF] bg-white px-5 py-4">
        <div className="flex justify-between gap-3 text-sm text-[#5A6B85]">
          <span>From: Priya Raman · Kaveri Exports</span>
          <span>09:42</span>
        </div>
        <p className="mt-2.5 text-[17px] font-medium">RFQ: 2×40HC Chennai → Hamburg</p>
        <p className={`mt-1.5 text-[15px] leading-normal ${BODY}`}>Cotton yarn, 38,000 kg, 120 cbm, FOB. Cargo ready 05 Dec.</p>
      </div>
      <div className="flex justify-center py-2.5" aria-hidden="true">
        <svg width="18" height="28" viewBox="0 0 18 28" fill="none" stroke="#1E90FF" strokeWidth="1.5">
          <path d="M9 0v26M2 19l7 7 7-7" />
        </svg>
      </div>
      <div className="bg-[var(--lcm-navy,#0B2B5B)] p-5 text-white">
        <div className="flex items-baseline justify-between">
          <span className="text-[13px] font-medium uppercase tracking-[0.14em]">Enquiry draft</span>
          <span className="text-sm">Confidence 93%</span>
        </div>
        <div className="mb-4 mt-2.5 h-[3px] bg-white/20">
          <div className="h-[3px] w-[93%] bg-[var(--lcm-primary,#1E90FF)]" />
        </div>
        <dl className="m-0 grid grid-cols-2 gap-x-5 gap-y-3 text-[15px]">
          {fields.map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs uppercase tracking-[0.1em] text-[#C9D8EE]">{k}</dt>
              <dd className="m-0">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-4 flex gap-2" aria-hidden="true">
          <span className="bg-[var(--lcm-primary,#1E90FF)] px-3.5 py-2 text-[15px] font-medium">Approve</span>
          <span className="border border-white/50 px-3.5 py-2 text-[15px]">Edit</span>
        </div>
      </div>
    </figure>
  )
}

/** Pipeline board illustration (sample data). */
function PipelineMock() {
  return (
    <figure className="m-0 border border-[#C9D5E5] bg-white">
      <div className="flex items-center justify-between bg-[var(--lcm-navy,#0B2B5B)] px-4 py-3.5 text-sm text-white">
        <span className="font-medium">Enquiry pipeline</span>
        <span className="text-[#C9D8EE]">Sample data</span>
      </div>
      <div className="overflow-x-auto">
        <div className="min-w-[520px]">
          <div className="grid grid-cols-4 border-b border-[#DCE4EF] text-xs uppercase tracking-[0.1em] text-[#5A6B85]">
            {PIPELINE.map((c) => (
              <div key={c.stage} className="px-3.5 py-3">
                {c.stage}
              </div>
            ))}
          </div>
          <div className="grid min-h-[340px] grid-cols-4 gap-2.5 bg-[#F2F6FB] p-3.5">
            {PIPELINE.map((c) => (
              <div key={c.stage} className="flex flex-col gap-2.5">
                {c.cards.map(([client, lane]) => (
                  <div key={client} className={`p-2.5 text-[13px] ${CARD_TONE[c.tone]}`}>
                    <div className="font-medium">{client}</div>
                    <div className={c.tone === 'won' ? 'text-[#C9D8EE]' : 'text-[#5A6B85]'}>{lane}</div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </figure>
  )
}

/**
 * Cold-visitor landing — NgenSaaS freight sales CRM (Concept A · Editorial).
 */
export function LandingPage() {
  return (
    <MarketingLayout>
      <MarketingDocumentMeta title={MARKETING_SEO.home.title} description={MARKETING_SEO.home.description} />
      <MarketingJsonLd />

      {/* hero */}
      <section id="top" className={`${WRAP} grid grid-cols-1 items-center gap-12 pb-12 pt-12 sm:pt-16 lg:grid-cols-2`}>
        <MarketingReveal>
          <p className={`${EYEBROW} flex items-center gap-2.5`}>
            <span className="h-2.5 w-2.5 bg-[var(--lcm-danger,#FF1E2A)]" aria-hidden="true" />
            {MARKETING_HERO_COPY.eyebrow}
          </p>
          <h1 className="mt-6 text-5xl font-extralight leading-[1.02] tracking-[-0.035em] sm:text-6xl lg:text-[72px]">
            {MARKETING_HERO_COPY.h1Lead}
            <br />
            <span className="font-normal">{MARKETING_HERO_COPY.h1Strong}</span>
          </h1>
          <p className={`mt-7 max-w-[520px] text-xl leading-relaxed ${BODY}`}>{MARKETING_HERO_COPY.subhead}</p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Link to="/request-demo" className={BTN_PRIMARY} onClick={() => trackCtaClick(MARKETING_CTA_PRIMARY, 'hero')}>
              {MARKETING_CTA_PRIMARY}
            </Link>
            <a href="#workflow" className={BTN_OUTLINE}>
              See the workflow
            </a>
          </div>
          <p className="mt-6 text-[15px] text-[#5A6B85]">
            {MARKETING_TRIAL_DAYS}-day guided sandbox · Demo requests reviewed within one business day
          </p>
          <p className="mt-1 text-[15px] text-[#5A6B85]">{MARKETING_HERO_COPY.icpStrip}</p>
        </MarketingReveal>
        <MarketingReveal>
          <HeroLeadVisual />
        </MarketingReveal>
      </section>

      {/* fact strip */}
      <section aria-label="At a glance" className="border-y border-[#DCE4EF]">
        <div className={`${WRAP} grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4`}>
          {FACTS.map((f, i) => (
            <div
              key={f.label}
              className={`py-8 sm:px-6 ${i === 0 ? 'sm:pl-0' : ''} ${i < FACTS.length - 1 ? 'border-b border-[#DCE4EF] sm:border-b-0 lg:border-r' : ''}`}
            >
              <div className="text-5xl font-extralight leading-none">
                {f.value}
                {f.unit ? <span className="text-[22px]">{f.unit}</span> : null}
              </div>
              <div className={`mt-2 text-base ${BODY}`}>{f.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* lead capture */}
      <section id="capture" className={`${WRAP} py-16 sm:py-20`}>
        <MarketingReveal>
          <p className={EYEBROW}>Lead auto-capture</p>
          <h2 className={`${H2} mt-4 max-w-[820px] lg:text-[52px]`}>
            Your clients keep writing the way they always have. The enquiry writes itself.
          </h2>
          <p className={`mt-6 max-w-[680px] text-[19px] leading-relaxed ${BODY}`}>
            Link your work e-mail and business numbers once. NgenSaaS reads each message from a known client, extracts
            the shipment and queues a draft for your review — it never approves on its own.
          </p>
        </MarketingReveal>
        <MarketingRevealStagger as="ol" className="mt-10 grid grid-cols-1 border border-[#DCE4EF] sm:grid-cols-2 lg:grid-cols-4">
          {CAPTURE_STEPS.map((s, i) => (
            <MarketingRevealItem
              as="li"
              key={s.n}
              className={`list-none p-7 ${i < CAPTURE_STEPS.length - 1 ? 'border-b border-[#DCE4EF] lg:border-b-0 lg:border-r' : ''}`}
            >
              <div className="mb-5">
                <CaptureVisual kind={s.visual} />
              </div>
              <div className="text-[40px] font-extralight text-[var(--lcm-primary,#1E90FF)]">{s.n}</div>
              <h3 className="mt-2 text-[21px] font-medium">{s.title}</h3>
              <p className={`mt-2 text-base leading-relaxed ${BODY}`}>{s.body}</p>
            </MarketingRevealItem>
          ))}
        </MarketingRevealStagger>
      </section>

      {/* workflow */}
      <section id="workflow" className="border-y border-[#DCE4EF] bg-[#F2F6FB]">
        <div className={`${WRAP} grid grid-cols-1 items-center gap-12 py-16 sm:py-20 lg:grid-cols-2`}>
          <MarketingReveal>
            <p className={EYEBROW}>One workflow</p>
            <h2 className={`${H2} mt-4`}>From the first message to the paid invoice.</h2>
            <p className={`mt-6 text-lg leading-relaxed ${BODY}`}>
              Sales, pricing and accounts work on the same record. No re-keying between a spreadsheet, a mailbox and a
              billing tool.
            </p>
            <ol className="mt-9 border-t border-[#C9D5E5] p-0">
              {WORKFLOW.map((w) => (
                <li key={w.n} className="flex list-none gap-5 border-b border-[#C9D5E5] py-4">
                  <span className="w-8 text-[15px] text-[#5A6B85]">{w.n}</span>
                  <span className="text-lg">
                    <strong className="font-medium">{w.title}</strong> — {w.body}
                  </span>
                </li>
              ))}
            </ol>
          </MarketingReveal>
          <MarketingReveal>
            <PipelineMock />
          </MarketingReveal>
        </div>
      </section>

      {/* capabilities */}
      <section id="features" className={`${WRAP} py-16 sm:py-20`}>
        <MarketingReveal>
          <h2 className={`${H2} max-w-[760px]`}>Built for the freight sales desk — not another ERP.</h2>
        </MarketingReveal>
        <MarketingRevealStagger className="mt-10 grid grid-cols-1 border-t border-[var(--lcm-navy,#0B2B5B)] sm:grid-cols-2 lg:grid-cols-4">
          {CAPABILITIES.map((c) => (
            <MarketingRevealItem key={c.title} className="py-8 pr-7">
              <Icon d={c.icon} className="h-[30px] w-[30px] text-[var(--lcm-primary,#1E90FF)]" />
              <h3 className="mb-1.5 mt-4 text-xl font-medium">{c.title}</h3>
              <p className={`text-base leading-relaxed ${BODY}`}>{c.body}</p>
            </MarketingRevealItem>
          ))}
        </MarketingRevealStagger>
      </section>

      {/* security */}
      <section id="security" className="bg-[var(--lcm-navy,#0B2B5B)] text-white">
        <div className={`${WRAP} grid grid-cols-1 items-center gap-12 py-16 sm:py-20 lg:grid-cols-2`}>
          <MarketingReveal>
            <p className={`${EYEBROW} text-[#9CCBFF]`}>Security</p>
            <h2 className={`${H2} mt-4`}>Your rates and clients stay yours.</h2>
            <p className="mt-6 max-w-[520px] text-[17px] leading-relaxed text-[#C9D8EE]">
              Each forwarder works in its own workspace on its own address. AI only drafts; your people approve,
              and every change is recorded.
            </p>
            <a href="#resources" className="mt-7 inline-block border border-white/60 px-5 py-3 text-base font-medium text-white hover:bg-white/10">
              Read the security standards
            </a>
          </MarketingReveal>
          <ul className="m-0 grid grid-cols-1 gap-px bg-white/20 p-0 sm:grid-cols-2">
            {SECURITY.map((s) => (
              <li key={s.title} className="list-none bg-[var(--lcm-navy,#0B2B5B)] p-6">
                <strong className="block text-lg font-medium">{s.title}</strong>
                <span className="text-base leading-relaxed text-[#C9D8EE]">{s.body}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* pricing */}
      <section id="pricing" className={`${WRAP} py-16 sm:py-20`}>
        <MarketingReveal>
          <h2 className={H2}>Priced per seat, sized to your desk.</h2>
          <p className="mt-4 text-[17px] text-[#5A6B85]">{MARKETING_PRICING_NOTE}</p>
        </MarketingReveal>
        <div className="mt-10 grid grid-cols-1 border border-[#DCE4EF] lg:grid-cols-3">
          {MARKETING_PLANS.map((plan, i) => {
            const featured = plan.featured
            const enterprise = plan.id === 'business'
            return (
              <div
                key={plan.id}
                data-testid={`pricing-plan-${plan.id}`}
                className={`flex flex-col p-9 ${featured ? 'bg-[var(--lcm-navy,#0B2B5B)] text-white' : ''} ${
                  i < MARKETING_PLANS.length - 1 ? 'border-b border-[#DCE4EF] lg:border-b-0 lg:border-r' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-[15px] font-medium uppercase tracking-[0.14em]">{plan.name}</h3>
                  {featured ? (
                    <span className="bg-[var(--lcm-danger,#FF1E2A)] px-2 py-1 text-[13px] font-semibold text-white">Most chosen</span>
                  ) : null}
                </div>
                <div className="mt-5 text-[52px] font-extralight leading-none">{formatMarketingPriceInr(plan.fromPriceInr)}</div>
                <div className={`mt-2 text-[15px] ${featured ? 'text-[#C9D8EE]' : 'text-[#5A6B85]'}`}>
                  per seat / month · {plan.seats} seats{plan.audience ? ` · ${plan.audience}` : ''}
                </div>
                <ul className={`mt-6 flex-1 space-y-2 p-0 text-base ${featured ? 'text-[#E6F4FF]' : BODY}`}>
                  {plan.features.map((f) => (
                    <li key={f} className="flex list-none gap-2.5">
                      <span aria-hidden="true" className={featured ? 'text-[#9CCBFF]' : 'text-[var(--lcm-primary,#1E90FF)]'}>
                        —
                      </span>
                      {f}
                    </li>
                  ))}
                </ul>
                {enterprise ? (
                  <Link to="/contact" className={`mt-8 self-start ${BTN_OUTLINE} !py-3`} onClick={() => trackCtaClick(MARKETING_CTA_CONTACT, `pricing_${plan.id}`)}>
                    {MARKETING_CTA_CONTACT}
                  </Link>
                ) : (
                  <Link
                    to="/request-demo"
                    className={`mt-8 self-start ${featured ? BTN_PRIMARY : BTN_OUTLINE} !py-3`}
                    onClick={() => trackCtaClick(MARKETING_CTA_PRIMARY, `pricing_${plan.id}`)}
                  >
                    {MARKETING_CTA_PRIMARY}
                  </Link>
                )}
              </div>
            )
          })}
        </div>
        <ul className="mt-6 space-y-1 p-0 text-sm text-[#5A6B85]">
          {MARKETING_PRICING_FOOTNOTES.map((n) => (
            <li key={n} className="list-none">
              {n}
            </li>
          ))}
        </ul>
      </section>

      {/* faq */}
      <section id="faq" className="border-t border-[#DCE4EF]">
        <div className={`${WRAP} py-16 sm:py-20`}>
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <h2 className={H2}>Questions forwarders ask first</h2>
              <p className={`mt-4 max-w-[620px] text-[17px] leading-relaxed ${BODY}`}>
                Trials, pricing, data and security — the short answers. Anything else, ask us directly.
              </p>
            </div>
            <a href="#contact" className={`${BTN_OUTLINE} !py-3`}>
              Ask a question
            </a>
          </div>
          <div className="mt-10 grid grid-cols-1 gap-x-14 lg:grid-cols-2">
            {[FAQ_LEFT, FAQ_RIGHT].map((column, i) => (
              <div key={i} className={`border-t border-[var(--lcm-navy,#0B2B5B)] ${i === 1 ? 'border-t-0 lg:border-t' : ''}`}>
                {column.map((f) => (
                  <details key={f.q} className="group border-b border-[#DCE4EF] py-4">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[17px] font-normal [&::-webkit-details-marker]:hidden">
                      {f.q}
                      <span aria-hidden="true" className="text-2xl font-extralight text-[var(--lcm-primary,#1E90FF)] transition-transform group-open:rotate-45">
                        +
                      </span>
                    </summary>
                    <p className={`mt-3 text-base leading-relaxed ${BODY}`}>{f.a}</p>
                  </details>
                ))}
              </div>
            ))}
          </div>
        </div>
      </section>

      <MarketingResourcesSection />

      {/* cta */}
      <section id="demo" className="bg-[var(--lcm-primary,#1E90FF)]">
        <div className={`${WRAP} flex flex-wrap items-center justify-between gap-7 py-16`}>
          <h2 className="max-w-[700px] text-4xl font-extralight leading-[1.1] tracking-[-0.03em] text-[var(--lcm-navy,#0B2B5B)] sm:text-[44px]">
            See your own lanes in NgenSaaS this week.
          </h2>
          <Link
            to="/request-demo"
            className="bg-[var(--lcm-navy,#0B2B5B)] px-7 py-[18px] text-[19px] font-semibold text-white hover:bg-[#071E42]"
            onClick={() => trackCtaClick(MARKETING_CTA_PRIMARY, 'cta_band')}
          >
            {MARKETING_CTA_PRIMARY}
          </Link>
        </div>
      </section>

      <MarketingContactSection />
    </MarketingLayout>
  )
}
