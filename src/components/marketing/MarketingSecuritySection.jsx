import { FaIcon } from '../ui/FaIcon'
import { MARKETING_SECURITY_IMAGE, MARKETING_TECH_IMAGE } from '../../config/marketingImages'
import { MarketingReveal, MarketingRevealItem, MarketingRevealStagger } from './MarketingReveal'

const CARDS = [
  {
    icon: 'table-cells-large',
    title: 'Tenant isolation',
    body: 'Each forwarder gets an isolated workspace. Staff queries are scoped to the active tenant so sales data stays inside the right company boundary.',
  },
  {
    icon: 'lock',
    title: 'Auth & sessions',
    body: 'JWT and cookie-based sessions with MFA support and idle timeout. Platform admins and tenant staff follow separate privilege paths.',
  },
  {
    icon: 'shield-halved',
    title: 'Platform hardening',
    body: 'CSRF protection, request rate limits, security headers, and a CORS allowlist on the API — the same controls we run in production SaaS.',
  },
  {
    icon: 'clipboard-check',
    title: 'Auditability',
    body: 'Plan tiers include audit logging. Demo and contact submissions are reviewed manually in the platform console before any sandbox is created.',
  },
  {
    icon: 'gear',
    title: 'Controlled provisioning',
    body: 'Trials are not open self-serve: we approve demos, then provision a sandbox with a visible countdown so access stays intentional.',
  },
  {
    icon: 'users',
    title: 'Role-aware access',
    body: 'Staff roles and client-portal users see only what their job needs — pipeline, quotes, invoices, or shipper self-serve views.',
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
                Built as multi-tenant SaaS for freight sales — not a bolted-on spreadsheet. We design
                for isolation, controlled trials, and the same hardening patterns we run on the
                public API. We do not claim third-party certifications we have not completed.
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
                <span
                  className="flex h-10 w-10 items-center justify-center bg-[var(--lcm-primary,#2563eb)] text-white"
                  aria-hidden
                >
                  <FaIcon icon={c.icon} />
                </span>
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
