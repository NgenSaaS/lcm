import {
  MARKETING_CLIENT_LOGOS,
  MARKETING_PROOF,
  MARKETING_TESTIMONIALS,
} from '../../config/marketingContact'
import { MARKETING_EARLY_ACCESS } from '../../config/marketingCopy'

/**
 * Soft proof — attributed anonymized quote + chips near conversion path.
 */
export function MarketingProofBand() {
  const hasTestimonials = MARKETING_TESTIMONIALS.length > 0
  const hasLogos = MARKETING_CLIENT_LOGOS.length > 0

  return (
    <section
      className="border-b border-[var(--lcm-border,#e2e8f0)] bg-white"
      aria-label="Why teams evaluate NgenSaaS"
    >
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-8 sm:py-14">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--lcm-primary,#1E90FF)]">
          {MARKETING_PROOF.eyebrow}
        </p>
        <blockquote className="mt-5 max-w-3xl border-l-2 border-[var(--lcm-danger,#FF1E2A)] pl-5">
          <p className="text-lg font-medium leading-snug text-slate-900 sm:text-xl sm:leading-snug">
            “{MARKETING_PROOF.quote}”
          </p>
          {MARKETING_PROOF.quoteAttrib ? (
            <footer className="mt-3 text-sm text-slate-500">— {MARKETING_PROOF.quoteAttrib}</footer>
          ) : null}
        </blockquote>

        {hasTestimonials ? (
          <div className="mt-10 grid gap-6 sm:grid-cols-2">
            {MARKETING_TESTIMONIALS.map((t) => (
              <blockquote
                key={t.attrib || t.quote}
                className="border border-[var(--lcm-border,#e2e8f0)] bg-[var(--lcm-bg,#f8fafc)] p-5"
              >
                <p className="text-sm leading-relaxed text-slate-800">“{t.quote}”</p>
                {t.attrib ? (
                  <footer className="mt-3 text-xs font-medium text-slate-500">— {t.attrib}</footer>
                ) : null}
              </blockquote>
            ))}
          </div>
        ) : null}

        {hasLogos ? (
          <div className="mt-10">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-500">
              Trusted by forwarders
            </p>
            <ul className="mt-4 flex flex-wrap items-center gap-6">
              {MARKETING_CLIENT_LOGOS.map((logo) => (
                <li key={logo.name}>
                  {logo.href ? (
                    <a href={logo.href} target="_blank" rel="noopener noreferrer">
                      <img
                        src={logo.src}
                        alt={logo.name}
                        className="h-8 w-auto max-w-[120px] object-contain opacity-80 grayscale transition hover:opacity-100 hover:grayscale-0"
                      />
                    </a>
                  ) : (
                    <img
                      src={logo.src}
                      alt={logo.name}
                      className="h-8 w-auto max-w-[120px] object-contain opacity-80 grayscale"
                    />
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="mt-10 border border-[var(--lcm-border,#e2e8f0)] bg-[var(--lcm-bg,#f8fafc)] p-5">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--lcm-primary,#2563eb)]">
            {MARKETING_EARLY_ACCESS.eyebrow}
          </p>
          <h3 className="mt-2 text-base font-bold text-slate-900">{MARKETING_EARLY_ACCESS.title}</h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">{MARKETING_EARLY_ACCESS.body}</p>
        </div>

        <ul className="mt-8 flex flex-wrap gap-2">
          {MARKETING_PROOF.chips.map((p) => (
            <li
              key={p.label}
              className="border border-[var(--lcm-border,#e2e8f0)] bg-[var(--lcm-bg,#f8fafc)] px-3 py-1.5 text-sm"
            >
              <span className="font-semibold text-slate-900">{p.label}</span>
              <span className="text-slate-500"> · {p.detail}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
