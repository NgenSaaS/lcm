import { MARKETING_PROOF } from '../../config/marketingContact'

/**
 * Soft proof — attributed anonymized quote + chips near conversion path.
 */
export function MarketingProofBand() {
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
