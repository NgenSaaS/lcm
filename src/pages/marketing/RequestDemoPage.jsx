import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { MarketingLayout } from '../../layouts/MarketingLayout'
import { MarketingDocumentMeta } from '../../components/marketing/MarketingDocumentMeta'
import { MARKETING_SEO } from '../../config/marketingSeo'
import { apiClient } from '../../services/apiClient'
import { trackDemoSubmit } from '../../utils/marketingAnalytics'
import {
  hasFieldErrors,
  validateDemoForm,
} from '../../utils/marketingFormValidation'

const fieldBase =
  'mt-1 w-full border bg-white px-3 py-2 text-sm outline-none focus:border-[var(--lcm-primary,#2563eb)]'

function fieldClass(invalid) {
  return `${fieldBase} ${invalid ? 'border-red-500' : 'border-[var(--lcm-border,#e2e8f0)]'}`
}

const PLAN_LABELS = {
  starter: 'Starter',
  growth: 'Growth',
  business: 'Business',
}

const SEAT_BANDS = ['1–5', '6–20', '21–50', '51+']
const CURRENT_TOOLS = ['Excel / spreadsheets', 'WhatsApp / email only', 'Generic CRM', 'Other TMS / FFMS']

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
  const [phone, setPhone] = useState('')
  const [country, setCountry] = useState('')
  const [seatBand, setSeatBand] = useState('')
  const [currentTool, setCurrentTool] = useState('')
  const [rfpDeadline, setRfpDeadline] = useState('')
  const [scopeNote, setScopeNote] = useState(() =>
    planLabel ? `Interested in ${planLabel} plan.` : '',
  )
  const [ndaAccepted, setNdaAccepted] = useState(false)
  const [file, setFile] = useState(null)
  const [honeypot, setHoneypot] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})

  const planHint = useMemo(() => planLabel, [planLabel])

  async function onSubmit(e) {
    e.preventDefault()
    setError('')
    if (honeypot.trim()) {
      setDone(true)
      return
    }
    const errors = validateDemoForm({
      companyName,
      contactName,
      contactEmail,
      ndaAccepted,
    })
    setFieldErrors(errors)
    if (hasFieldErrors(errors)) return

    setBusy(true)
    try {
      const fd = new FormData()
      fd.append('companyName', companyName.trim())
      fd.append('contactName', contactName.trim())
      fd.append('contactEmail', contactEmail.trim())
      fd.append('ndaAccepted', ndaAccepted ? 'true' : 'false')
      if (rfpDeadline.trim()) fd.append('rfpDeadline', rfpDeadline.trim())

      const extras = []
      if (planHint) extras.push(`Plan interest: ${planHint}`)
      if (seatBand) extras.push(`Seats band: ${seatBand}`)
      if (country.trim()) extras.push(`Country / region: ${country.trim()}`)
      if (currentTool) extras.push(`Current tools: ${currentTool}`)
      if (phone.trim()) extras.push(`Phone / WhatsApp: ${phone.trim()}`)

      let note = scopeNote.trim()
      if (extras.length) {
        const block = extras.join('\n')
        note = note ? `${note}\n\n${block}` : block
      }
      if (note) fd.append('scopeNote', note)
      if (file) fd.append('proposal', file)
      await apiClient.post('/api/public/demo-requests', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      trackDemoSubmit()
      setDone(true)
    } catch (err) {
      const d = err?.response?.data?.detail
      setError(
        typeof d === 'string'
          ? d
          : 'Oops, something went wrong. Please try again or email us at hello@ngensaas.shop.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <MarketingLayout>
      <MarketingDocumentMeta
        title={MARKETING_SEO.requestDemo.title}
        description={MARKETING_SEO.requestDemo.description}
      />
      <div className="mx-auto max-w-lg px-4 py-14 sm:px-8">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--lcm-primary,#2563eb)]">
          Demo
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900">
          Schedule a Free Demo
        </h1>
        <p className="mt-3 text-sm text-slate-600">
          We usually review every request within <strong>one business day</strong>. When approved,
          you get a sandbox trial workspace with a countdown timer in the app header. Optionally
          attach an RFP or proposal (PDF/DOCX).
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
              Thanks — we usually review within one business day and email you when your trial
              workspace is ready.
            </p>
            <ul className="mt-4 list-inside list-disc space-y-1 text-slate-600">
              <li>Watch for credentials from our team</li>
              <li>Trial includes full sales pipeline chrome and a header countdown</li>
              <li>
                Questions sooner?{' '}
                <a
                  className="font-semibold text-[var(--lcm-primary,#2563eb)] underline"
                  href="mailto:hello@ngensaas.shop"
                >
                  hello@ngensaas.shop
                </a>
              </li>
            </ul>
            <Link to="/" className="mt-4 inline-block text-[var(--lcm-primary,#2563eb)] underline">
              Back to home
            </Link>
          </div>
        ) : (
          <form
            onSubmit={onSubmit}
            noValidate
            className="relative mt-8 space-y-4 border border-[var(--lcm-border,#e2e8f0)] bg-white p-6"
          >
            <div className="absolute -left-[9999px] h-0 w-0 overflow-hidden" aria-hidden>
              <label>
                Website
                <input
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                />
              </label>
            </div>
            <label className="block text-sm font-medium">
              Company
              <input
                id="demo-company"
                className={fieldClass(Boolean(fieldErrors.companyName))}
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                autoComplete="organization"
                placeholder="Your freight company"
                aria-invalid={fieldErrors.companyName ? 'true' : undefined}
                aria-describedby={fieldErrors.companyName ? 'demo-company-error' : undefined}
              />
              {fieldErrors.companyName ? (
                <p id="demo-company-error" className="mt-1 text-xs text-[var(--lcm-danger,#dc2626)]">
                  {fieldErrors.companyName}
                </p>
              ) : null}
            </label>
            <label className="block text-sm font-medium">
              Contact name
              <input
                id="demo-name"
                className={fieldClass(Boolean(fieldErrors.contactName))}
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                autoComplete="name"
                aria-invalid={fieldErrors.contactName ? 'true' : undefined}
                aria-describedby={fieldErrors.contactName ? 'demo-name-error' : undefined}
              />
              {fieldErrors.contactName ? (
                <p id="demo-name-error" className="mt-1 text-xs text-[var(--lcm-danger,#dc2626)]">
                  {fieldErrors.contactName}
                </p>
              ) : null}
            </label>
            <label className="block text-sm font-medium">
              Work email
              <input
                id="demo-email"
                type="email"
                className={fieldClass(Boolean(fieldErrors.contactEmail))}
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                autoComplete="email"
                placeholder="name@company.com"
                aria-invalid={fieldErrors.contactEmail ? 'true' : undefined}
                aria-describedby={fieldErrors.contactEmail ? 'demo-email-error' : undefined}
              />
              {fieldErrors.contactEmail ? (
                <p id="demo-email-error" className="mt-1 text-xs text-[var(--lcm-danger,#dc2626)]">
                  {fieldErrors.contactEmail}
                </p>
              ) : null}
            </label>
            <label className="block text-sm font-medium">
              Phone / WhatsApp (optional)
              <input
                type="tel"
                className={fieldClass(false)}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                autoComplete="tel"
              />
            </label>
            <label className="block text-sm font-medium">
              Country / region (optional)
              <input
                className={fieldClass(false)}
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="e.g. India · UAE · Singapore"
                autoComplete="country-name"
              />
            </label>
            <label className="block text-sm font-medium">
              Team seats (optional)
              <select
                className={fieldClass(false)}
                value={seatBand}
                onChange={(e) => setSeatBand(e.target.value)}
              >
                <option value="">Select a band</option>
                {SEAT_BANDS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium">
              Current tools (optional)
              <select
                className={fieldClass(false)}
                value={currentTool}
                onChange={(e) => setCurrentTool(e.target.value)}
              >
                <option value="">Select</option>
                {CURRENT_TOOLS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium">
              RFP deadline (optional)
              <input
                className={fieldClass(false)}
                placeholder="YYYY-MM-DD or free text"
                value={rfpDeadline}
                onChange={(e) => setRfpDeadline(e.target.value)}
              />
            </label>
            <label className="block text-sm font-medium">
              Notes / scope (optional)
              <textarea
                className={fieldClass(false)}
                rows={3}
                value={scopeNote}
                onChange={(e) => setScopeNote(e.target.value)}
              />
            </label>
            <label className="block text-sm font-medium">
              Upload RFP or proposal (optional)
              <input
                type="file"
                className={`${fieldClass(false)} file:mr-3 file:border-0 file:bg-slate-100 file:px-2 file:py-1`}
                accept=".pdf,.doc,.docx,.xlsx"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </label>
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input
                id="demo-nda"
                type="checkbox"
                className="mt-1"
                checked={ndaAccepted}
                onChange={(e) => setNdaAccepted(e.target.checked)}
                aria-invalid={fieldErrors.ndaAccepted ? 'true' : undefined}
                aria-describedby={fieldErrors.ndaAccepted ? 'demo-nda-error' : undefined}
              />
              <span>
                I agree that shared materials may be used to prepare a demo tenant and acknowledge
                the{' '}
                <Link to="/privacy" className="font-semibold text-[var(--lcm-primary,#2563eb)] underline">
                  Privacy Policy
                </Link>
                . We never ask for passwords on this form.
              </span>
            </label>
            {fieldErrors.ndaAccepted ? (
              <p id="demo-nda-error" className="text-xs text-[var(--lcm-danger,#dc2626)]">
                {fieldErrors.ndaAccepted}
              </p>
            ) : null}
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
              {busy ? 'Submitting…' : 'Schedule a Free Demo'}
            </button>
          </form>
        )}
      </div>
    </MarketingLayout>
  )
}
