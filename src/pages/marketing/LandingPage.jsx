import { Link } from 'react-router-dom'

const font = "font-[family-name:var(--font-lcm-sans,'IBM_Plex_Sans',system-ui,sans-serif)]"

/**
 * Marketing landing — IBM Plex, app blue/red tokens, shared square edges.
 * Hero: brand + one headline + one line + CTAs. Pricing / how-it-works below fold.
 */
export function LandingPage() {
  return (
    <div
      className={`${font} min-h-screen bg-[var(--lcm-bg,#f8fafc)] text-[var(--lcm-text,#0f172a)]`}
    >
      <header className="border-b border-[var(--lcm-border,#e2e8f0)] bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4 sm:px-10">
          <div className="text-lg font-semibold tracking-tight">
            <span className="text-[var(--lcm-primary,#2563eb)]">Logistics</span>{' '}
            <span className="text-[var(--lcm-danger,#dc2626)]">CRM</span>
          </div>
          <nav className="flex items-center gap-3 text-sm">
            <a href="#pricing" className="text-slate-600 hover:text-slate-900">
              Pricing
            </a>
            <Link
              to="/login"
              className="border border-[var(--lcm-border,#e2e8f0)] bg-white px-3 py-2 font-semibold text-slate-800 hover:bg-slate-50"
            >
              Sign in
            </Link>
            <Link
              to="/request-demo"
              className="bg-[var(--lcm-primary,#2563eb)] px-3 py-2 font-semibold text-white hover:bg-[var(--lcm-primary-hover,#1d4ed8)]"
            >
              Request demo
            </Link>
          </nav>
        </div>
      </header>

      <section className="relative overflow-hidden border-b border-[var(--lcm-border,#e2e8f0)]">
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 70% 50% at 10% 0%, rgba(37,99,235,0.12), transparent 55%), radial-gradient(ellipse 50% 40% at 90% 20%, rgba(220,38,38,0.08), transparent 50%)',
          }}
          aria-hidden
        />
        <div className="relative mx-auto flex min-h-[70vh] max-w-5xl flex-col justify-center px-6 py-16 sm:px-10">
          <p className="text-[11px] font-bold uppercase tracking-[0.35em] text-[var(--lcm-primary,#2563eb)]">
            Logistics CRM
          </p>
          <h1 className="mt-4 max-w-3xl text-4xl font-semibold tracking-tight text-slate-900 sm:text-5xl sm:leading-[1.1]">
            Freight sales CRM for forwarders who need speed, not another ERP.
          </h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
            Enquiry → quote → invoice → client portal in one workspace. Request a guided demo —
            we provision your trial tenant when approved.
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <Link
              to="/request-demo"
              className="bg-[var(--lcm-primary,#2563eb)] px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-[var(--lcm-primary-hover,#1d4ed8)]"
            >
              Request a demo
            </Link>
            <Link
              to="/login"
              className="border border-[var(--lcm-border,#e2e8f0)] bg-white px-5 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              Sign in
            </Link>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-6 py-14 sm:px-10">
        <h2 className="text-xl font-semibold text-slate-900">How it works</h2>
        <p className="mt-2 max-w-2xl text-sm text-slate-600">
          Assisted onboarding for your team. Upload an RFP or proposal if you already have one.
        </p>
        <ol className="mt-8 grid gap-6 sm:grid-cols-3">
          {[
            {
              t: '1. Request',
              d: 'Tell us about your company and optionally attach your RFP or proposal.',
            },
            {
              t: '2. Approve',
              d: 'Our team reviews and provisions a sandbox trial workspace for you.',
            },
            {
              t: '3. Trial',
              d: 'A countdown timer in the app header shows remaining trial time; upgrade anytime.',
            },
          ].map((s) => (
            <li
              key={s.t}
              className="border border-[var(--lcm-border,#e2e8f0)] bg-white p-5"
            >
              <div className="text-sm font-bold text-[var(--lcm-primary,#2563eb)]">{s.t}</div>
              <p className="mt-2 text-sm text-slate-600">{s.d}</p>
            </li>
          ))}
        </ol>
      </section>

      <section
        id="pricing"
        className="border-t border-[var(--lcm-border,#e2e8f0)] bg-white"
      >
        <div className="mx-auto max-w-5xl px-6 py-14 sm:px-10">
          <h2 className="text-xl font-semibold text-slate-900">Plans</h2>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">
            Start with a guided trial. Seat billing is via Stripe; freight payment collection uses
            Razorpay when you enable it.
          </p>
          <div className="mt-8 grid gap-4 sm:grid-cols-3">
            {[
              { name: 'Starter', seats: '5 seats', note: 'Pipeline + quotes + portal' },
              { name: 'Growth', seats: '20 seats', note: 'Reports + branding + import' },
              { name: 'Business', seats: '100 seats', note: 'API access + SSO options' },
            ].map((p) => (
              <div
                key={p.name}
                className="border border-[var(--lcm-border,#e2e8f0)] p-5"
              >
                <div className="text-lg font-semibold">{p.name}</div>
                <div className="mt-1 text-sm text-[var(--lcm-danger,#dc2626)]">{p.seats}</div>
                <p className="mt-2 text-sm text-slate-600">{p.note}</p>
              </div>
            ))}
          </div>
          <div className="mt-8">
            <Link
              to="/request-demo"
              className="inline-block bg-[var(--lcm-primary,#2563eb)] px-5 py-3 text-sm font-semibold text-white hover:bg-[var(--lcm-primary-hover,#1d4ed8)]"
            >
              Talk to us — request demo
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-[var(--lcm-border,#e2e8f0)] py-8 text-center text-xs text-slate-500">
        Logistics CRM — freight sales workspace. Not a customs/WMS suite.
      </footer>
    </div>
  )
}
