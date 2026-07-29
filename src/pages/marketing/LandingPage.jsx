import { Link } from 'react-router-dom'

export function LandingPage() {
  return (
    <div className="min-h-screen bg-slate-100 text-slate-800">
      <header className="border-b border-slate-200 bg-slate-900 px-6 py-10 text-white">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-slate-400">Logistics CRM</p>
        <h1 className="mt-2 max-w-2xl text-3xl font-bold tracking-tight sm:text-4xl">
          Freight sales CRM for forwarders who need speed, not another ERP.
        </h1>
        <p className="mt-3 max-w-xl text-slate-300">
          Run enquiry → quote → invoice → portal in one workspace. Start a 14-day sandbox trial, or
          request a 30-day audit box for diligence.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            to="/register"
            className="bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500"
          >
            Start free trial
          </Link>
          <Link
            to="/request-audit"
            className="border border-slate-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Request audit box
          </Link>
          <Link to="/login" className="px-4 py-2.5 text-sm font-semibold text-slate-300 hover:text-white">
            Sign in
          </Link>
        </div>
      </header>
      <main className="mx-auto grid max-w-4xl gap-6 px-6 py-10 sm:grid-cols-2">
        <section className="border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">Sandbox trial</h2>
          <p className="mt-2 text-sm text-slate-600">
            Email-verified auto-provision on the same production stack. Header countdown until day 14.
            Upgrade anytime via Stripe.
          </p>
        </section>
        <section className="border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">Audit box</h2>
          <p className="mt-2 text-sm text-slate-600">
            Platform-approved diligence workspace for RFPs. 30-day TTL, heightened logging, evidence
            pack links — not a SOC badge.
          </p>
        </section>
      </main>
      <footer className="border-t border-slate-200 px-6 py-6 text-xs text-slate-500">
        By continuing you agree to our Terms, AUP, and Privacy policy (see docs/legal).
      </footer>
    </div>
  )
}
