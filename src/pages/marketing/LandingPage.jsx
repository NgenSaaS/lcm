import { Link } from 'react-router-dom'
import { isStagingSoftHide } from '../../utils/demoMode'

/**
 * Apex/marketing landing — brand-first first viewport for stakeholder demos.
 */
export function LandingPage() {
  const softHide = isStagingSoftHide()
  return (
    <div className="relative min-h-screen overflow-hidden bg-[#0b1220] text-slate-100">
      <div
        className="pointer-events-none absolute inset-0 opacity-90"
        style={{
          background:
            'radial-gradient(ellipse 80% 60% at 15% 20%, rgba(37,99,235,0.35), transparent 55%), radial-gradient(ellipse 70% 50% at 85% 10%, rgba(15,118,110,0.28), transparent 50%), linear-gradient(180deg, #0b1220 0%, #111827 55%, #0f172a 100%)',
        }}
        aria-hidden
      />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            'url("data:image/svg+xml,%3Csvg width=\'60\' height=\'60\' viewBox=\'0 0 60 60\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cg fill=\'none\' fill-rule=\'evenodd\'%3E%3Cg fill=\'%23ffffff\' fill-opacity=\'1\'%3E%3Cpath d=\'M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h-4v2h4v4h2V6h4V4h-4zM6 34v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6 4V0H4v4H0v2h4v4h2V6h4V4H6z\'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")',
        }}
        aria-hidden
      />

      <div className="relative mx-auto flex min-h-screen max-w-5xl flex-col justify-center px-6 py-16 sm:px-10">
        <p className="font-[family-name:var(--font-lcm-sans,'IBM_Plex_Sans',system-ui,sans-serif)] text-[11px] font-bold uppercase tracking-[0.35em] text-teal-300/90">
          Logistics CRM
        </p>
        <h1 className="mt-4 max-w-3xl font-[family-name:var(--font-lcm-sans,'IBM_Plex_Sans',system-ui,sans-serif)] text-4xl font-semibold tracking-tight text-white sm:text-5xl sm:leading-[1.1]">
          Freight sales CRM for forwarders who need speed, not another ERP.
        </h1>
        <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-300 sm:text-lg">
          Enquiry → quote → invoice → client portal in one workspace. Start a sandbox trial, or
          request an audit box for diligence.
        </p>
        <div className="mt-9 flex flex-wrap items-center gap-3">
          {!softHide ? (
            <Link
              to="/register"
              className="bg-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-900/40 transition hover:bg-blue-500"
            >
              Start free trial
            </Link>
          ) : null}
          <Link
            to="/login"
            className="border border-white/25 bg-white/5 px-5 py-3 text-sm font-semibold text-white backdrop-blur-sm transition hover:bg-white/10"
          >
            Sign in
          </Link>
          <Link
            to="/request-audit"
            className="px-4 py-3 text-sm font-medium text-slate-400 underline-offset-4 hover:text-white hover:underline"
          >
            Request audit box
          </Link>
        </div>
      </div>
    </div>
  )
}
