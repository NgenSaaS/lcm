import { Link } from 'react-router'
import { FaIcon } from '../ui/FaIcon'
import { ContactForm } from './ContactForm'
import { MARKETING_CONTACT } from '../../config/marketingContact'
import { MARKETING_CTA_PRIMARY } from '../../config/marketingCopy'
import { MARKETING_CONTACT_IMAGE } from '../../config/marketingImages'
import { MarketingReveal } from './MarketingReveal'

/**
 * Balanced contact — info cards fill the left; form on the right.
 */
export function MarketingContactSection() {
  const cards = [
    {
      icon: 'envelope',
      title: 'Email',
      body: MARKETING_CONTACT.email,
      href: `mailto:${MARKETING_CONTACT.email}`,
    },
    {
      icon: 'house',
      title: 'Office',
      body: MARKETING_CONTACT.address,
    },
    {
      icon: 'hourglass-half',
      title: 'Response',
      body: 'We reply on business days. Demo requests are usually reviewed within one business day.',
    },
  ]

  return (
    <section
      id="contact"
      className="border-t-4 border-[var(--lcm-danger,#dc2626)] bg-[var(--lcm-bg,#f8fafc)]"
    >
      <div className="mx-auto max-w-[1360px] px-4 py-14 sm:px-8 sm:py-16">
        <MarketingReveal className="mb-10 max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-[var(--lcm-primary,#2563eb)]">
            Contact
          </p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Talk to our team
          </h2>
          <p className="mt-3 text-sm text-slate-600 sm:text-base">
            Questions about fit, migration, or enterprise rollout? Send a note — we follow up
            manually.
          </p>
        </MarketingReveal>

        <MarketingReveal
          delay={0.08}
          className="grid gap-0 border border-[var(--lcm-border,#e2e8f0)] bg-white lg:grid-cols-2"
        >
          <div className="relative border-b border-[var(--lcm-border,#e2e8f0)] lg:border-b-0 lg:border-r">
            <div className="absolute inset-y-0 left-0 w-1 bg-[var(--lcm-primary,#2563eb)]" aria-hidden />
            <div className="space-y-4 p-6 sm:p-8">
              {cards.map((c) => (
                <div
                  key={c.title}
                  className="flex gap-4 border border-[var(--lcm-border,#e2e8f0)] bg-[var(--lcm-bg,#f8fafc)] p-4"
                >
                  <span
                    className="flex h-11 w-11 shrink-0 items-center justify-center bg-[var(--lcm-primary,#2563eb)] text-white"
                    aria-hidden
                  >
                    <FaIcon icon={c.icon} />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      {c.title}
                    </div>
                    {c.href ? (
                      <a
                        href={c.href}
                        className="mt-1 block break-all text-sm font-semibold text-slate-900 hover:text-[var(--lcm-primary,#2563eb)]"
                      >
                        {c.body}
                      </a>
                    ) : (
                      <p className="mt-1 text-sm font-semibold text-slate-900">{c.body}</p>
                    )}
                  </div>
                </div>
              ))}

              <div className="relative mt-2 overflow-hidden">
                <img
                  src={MARKETING_CONTACT_IMAGE.src}
                  alt=""
                  loading="lazy"
                  className="h-36 w-full object-cover"
                />
                <div className="absolute inset-0 bg-slate-900/45" aria-hidden />
                <p className="absolute bottom-3 left-3 right-3 text-sm font-semibold text-white">
                  Prefer a trial workspace?{' '}
                  <Link to="/request-demo" className="underline">
                    {MARKETING_CTA_PRIMARY}
                  </Link>
                </p>
              </div>
            </div>
          </div>

          <div className="p-6 sm:p-8">
            <h3 className="text-lg font-bold text-slate-900">Send a message</h3>
            <p className="mt-1 text-sm text-slate-600">We never ask for passwords on this form.</p>
            <ContactForm id="contact-form" className="mt-6 !border-0 !bg-transparent !p-0" />
          </div>
        </MarketingReveal>
      </div>
    </section>
  )
}
