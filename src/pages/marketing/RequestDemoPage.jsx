import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { MarketingLayout } from '../../layouts/MarketingLayout'
import { MarketingDocumentMeta } from '../../components/marketing/MarketingDocumentMeta'
import { apiClient } from '../../services/apiClient'

const field =
  'mt-1 w-full border border-[var(--lcm-border,#e2e8f0)] bg-white px-3 py-2 text-sm outline-none focus:border-[var(--lcm-primary,#2563eb)]'

const PLAN_LABELS = {
  starter: 'Starter',
  growth: 'Growth',
  business: 'Business',
}

/**
 * Demo request + optional RFP/proposal upload (multipart → Rust /api/public/demo-requests).
 */
export function RequestDemoPage() {
  const [searchParams] = useSearchParams()
  const planParam = (searchParams.get('plan') || '').toLowerCase()
  const planLabel = PLAN_LABELS[planParam] || ''

  const [companyName, setCompanyName] = useState('')
  const [contactName, setContactName] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [rfpDeadline, setRfpDeadline] = useState('')
  const [scopeNote, setScopeNote] = useState(() =>
    planLabel ? `Interested in ${planLabel} plan.` : '',
  )
  const [ndaAccepted, setNdaAccepted] = useState(false)
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')

  const planHint = useMemo(() => planLabel, [planLabel])

  async function onSubmit(e) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      const fd = new FormData()
      fd.append('companyName', companyName.trim())
      fd.append('contactName', contactName.trim())
      fd.append('contactEmail', contactEmail.trim())
      fd.append('ndaAccepted', ndaAccepted ? 'true' : 'false')
      if (rfpDeadline.trim()) fd.append('rfpDeadline', rfpDeadline.trim())
      let note = scopeNote.trim()
      if (planHint && !note.toLowerCase().includes(planHint.toLowerCase())) {
        note = note ? `${note}\n\nPlan interest: ${planHint}` : `Plan interest: ${planHint}`
      }
      if (note) fd.append('scopeNote', note)
      if (file) fd.append('proposal', file)
      await apiClient.post('/api/public/demo-requests', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      setDone(true)
    } catch (err) {
      const d = err?.response?.data?.detail
      setError(typeof d === 'string' ? d : err?.message || 'Request failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <MarketingLayout>
      <MarketingDocumentMeta
        title="Request a demo — Logistics CRM"
        description="Request a guided Logistics CRM demo. Optionally attach an RFP — we provision a sandbox trial when approved."
      />
      <div className="mx-auto max-w-lg px-4 py-14 sm:px-8">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--lcm-primary,#2563eb)]">
          Demo
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900">
          Request a demo
        </h1>
        <p className="mt-3 text-sm text-slate-600">
          We review every request. When approved, you get a sandbox trial workspace with a
          countdown timer in the app header. Optionally attach an RFP or proposal (PDF/DOCX).
        </p>
        {planHint ? (
          <p className="mt-3 border border-[var(--lcm-border,#e2e8f0)] bg-white px-3 py-2 text-sm text-slate-700">
            Selected plan interest: <strong>{planHint}</strong>
          </p>
        ) : null}

        {done ? (
          <div className="mt-8 border border-[var(--lcm-border,#e2e8f0)] bg-white p-6 text-sm">
            <p className="font-semibold text-[var(--lcm-primary,#2563eb)]">Request received</p>
            <p className="mt-2 text-slate-600">
              Thanks — we will email you when your trial workspace is ready.
            </p>
            <Link to="/" className="mt-4 inline-block text-[var(--lcm-primary,#2563eb)] underline">
              Back to home
            </Link>
          </div>
        ) : (
          <form
            onSubmit={onSubmit}
            className="mt-8 space-y-4 border border-[var(--lcm-border,#e2e8f0)] bg-white p-6"
          >
            <label className="block text-sm font-medium">
              Company
              <input
                className={field}
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                autoComplete="organization"
              />
            </label>
            <label className="block text-sm font-medium">
              Contact name
              <input
                className={field}
                required
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                autoComplete="name"
              />
            </label>
            <label className="block text-sm font-medium">
              Work email
              <input
                type="email"
                className={field}
                required
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                autoComplete="email"
              />
            </label>
            <label className="block text-sm font-medium">
              RFP deadline (optional)
              <input
                className={field}
                placeholder="YYYY-MM-DD or free text"
                value={rfpDeadline}
                onChange={(e) => setRfpDeadline(e.target.value)}
              />
            </label>
            <label className="block text-sm font-medium">
              Notes / scope (optional)
              <textarea
                className={field}
                rows={3}
                value={scopeNote}
                onChange={(e) => setScopeNote(e.target.value)}
              />
            </label>
            <label className="block text-sm font-medium">
              Upload RFP or proposal (optional)
              <input
                type="file"
                className={`${field} file:mr-3 file:border-0 file:bg-slate-100 file:px-2 file:py-1`}
                accept=".pdf,.doc,.docx,.xlsx"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </label>
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                className="mt-1"
                checked={ndaAccepted}
                onChange={(e) => setNdaAccepted(e.target.checked)}
                required
              />
              <span>
                I agree that shared materials may be used to prepare a demo tenant and acknowledge
                the privacy notice.
              </span>
            </label>
            {error ? (
              <p className="text-sm text-[var(--lcm-danger,#dc2626)]" role="alert">
                {error}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={busy}
              className="w-full bg-[var(--lcm-primary,#2563eb)] px-4 py-3 text-sm font-semibold text-white hover:bg-[var(--lcm-primary-hover,#1d4ed8)] disabled:opacity-60"
            >
              {busy ? 'Submitting…' : 'Submit demo request'}
            </button>
          </form>
        )}
      </div>
    </MarketingLayout>
  )
}
