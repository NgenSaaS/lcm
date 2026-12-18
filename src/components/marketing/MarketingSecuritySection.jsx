import { FaIcon } from '../ui/FaIcon'
import { MARKETING_SECURITY_IMAGE, MARKETING_TECH_IMAGE } from '../../config/marketingImages'
import { MARKETING_CONTACT } from '../../config/marketingContact'
import { MarketingReveal, MarketingRevealItem, MarketingRevealStagger } from './MarketingReveal'

const CARDS = [
  {
    icon: 'table-cells-large',
    title: 'Keep each forwarder’s data separate',
    status: 'Implemented',
    body: 'Multi-tenant workspaces so sales data stays inside the right company boundary — not mixed with other customers.',
  },
  {
    icon: 'lock',
    title: 'Secure sign-in for staff and shippers',
    status: 'Implemented',
    body: 'Signed-in sessions with MFA support and idle timeout. Staff and portal users follow separate access paths.',
  },
  {
    icon: 'shield-halved',
    title: 'Production-grade web protections',
    status: 'Implemented',
    body: 'HTTPS in transit, rate limits, and a locked-down API allowlist — the same controls we run on the public API.',
  },
  {
    icon: 'clipboard-check',
    title: 'See who changed what',
    status: 'Implemented',
    body: 'Audit logging on eligible tiers. Demo and contact submissions are reviewed manually before any sandbox is created.',
  },
  {
    icon: 'gear',
    title: 'Trials you approve first',
    status: 'Implemented',
    body: 'No open self-serve signup — we approve demos (usually within one business day), then provision a 14-day sandbox with a visible countdown.',
  },
  {
    icon: 'users',
    title: 'Right access for each role',
    status: 'Implemented',
    body: 'Staff roles and client-portal users see only what their job needs — pipeline, quotes, invoices, or shipper self-serve views.',
  },
  {
    icon: 'database',
    title: 'Backups & hosting region',
    status: 'Implemented',
    body: 'Tenant data is hosted in India with regular backups. Contact us for specific retention or residency questions.',
  },
  {
    icon: 'certificate',
    title: 'Formal certifications',
    status: 'Planned',
    body: 'We do not claim ISO/SOC certifications we have not completed. Security contact: hello@ngensaas.shop.',
  },
]

/**
 * Security & technical advantages — honest claims from the product stack.
 */
export function MarketingSecuritySection() {
  return (
    <section id="security" className="bg-white">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-8 sm:py-20">
        <div className="grid gap-12 lg:grid-cols-12 lg:items-start">
          <div className="lg:col-span-5">
            <MarketingReveal>
              <p className="text-xs font-bold uppercase tracking-[0.22em] text-[var(--lcm-danger,#dc2626)]">
                Trust & engineering
              </p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
                Security standards & technical advantages
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-slate-600 sm:text-base">
                Built as multi-tenant SaaS for freight sales — not a bolted-on spreadsheet. Labels
                below show what is live today vs on the roadmap. We do not claim third-party
                certifications we have not completed.
              </p>
              <p className="mt-3 text-sm text-slate-600">
                Security questions:{' '}
                <a
                  href={`mailto:${MARKETING_CONTACT.email}`}
                  className="font-semibold text-[var(--lcm-primary,#2563eb)] hover:underline"
                >
                  {MARKETING_CONTACT.email}
                </a>
              </p>
            </MarketingReveal>
            <MarketingReveal delay={0.12} className="mt-8 grid gap-3 sm:grid-cols-2">
              <img
                src={MARKETING_SECURITY_IMAGE.src}
                alt=""
                loading="lazy"
                className="h-40 w-full object-cover"
              />
              <img
                src={MARKETING_TECH_IMAGE.src}
                alt=""
                loading="lazy"
                className="h-40 w-full object-cover"
              />
            </MarketingReveal>
          </div>

          <MarketingRevealStagger className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
            {CARDS.map((c) => (
              <MarketingRevealItem
                key={c.title}
                className="border border-[var(--lcm-border,#e2e8f0)] border-t-[3px] border-t-[var(--lcm-primary,#2563eb)] bg-[var(--lcm-bg,#f8fafc)] p-5"
              >
                <div className="flex items-start justify-between gap-2">
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center bg-[var(--lcm-primary,#2563eb)] text-white"
                    aria-hidden
                  >
                    <FaIcon icon={c.icon} />
                  </span>
                  <span
                    className={`shrink-0 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                      c.status === 'Implemented'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {c.status}
                  </span>
                </div>
                <h3 className="mt-3 text-base font-bold text-slate-900">{c.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{c.body}</p>
              </MarketingRevealItem>
            ))}
          </MarketingRevealStagger>
        </div>
      </div>
    </section>
  )
}
