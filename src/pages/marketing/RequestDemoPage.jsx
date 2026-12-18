import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { MarketingLayout } from '../../layouts/MarketingLayout'
import { MarketingDocumentMeta } from '../../components/marketing/MarketingDocumentMeta'
import { MARKETING_SEO } from '../../config/marketingSeo'
import {
  MARKETING_CTA_PRIMARY,
  MARKETING_TRIAL_DAYS,
} from '../../config/marketingCopy'
import { apiClient } from '../../services/apiClient'
import { trackDemoSubmit, trackFormStart } from '../../utils/marketingAnalytics'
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
  business: 'Enterprise',
}

const SEAT_BANDS = ['1–5', '6–20', '21–50', '51+']
const CURRENT_TOOLS = ['Excel / spreadsheets', 'WhatsApp / email only', 'Generic CRM', 'Other TMS / FFMS']

/**
 * Demo request + optional RFP/proposal upload (multipart → Rust /api/public/demo-requests).
 */
export function RequestDemoPage() {
  const navigate = useNavigate()
  const formStarted = useRef(false)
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
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})

  const planHint = useMemo(() => planLabel, [planLabel])

  function onFormInteraction() {
    if (formStarted.current) return
    formStarted.current = true
    trackFormStart('demo')
  }

  async function onSubmit(e) {
    e.preventDefault()
    setError('')
    if (honeypot.trim()) {
      navigate('/thank-you?type=demo')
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
      navigate('/thank-you?type=demo')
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
          {MARKETING_CTA_PRIMARY}
        </h1>
        <p className="mt-3 text-sm text-slate-600">
          We usually review every request within <strong>one business day</strong>. When approved,
          you get a <strong>{MARKETING_TRIAL_DAYS}-day</strong> guided sandbox trial with a countdown
          timer in the app header. Optionally attach an RFP or proposal (PDF/DOCX/XLSX).
        </p>
        {planHint ? (
          <p className="mt-3 border border-[var(--lcm-border,#e2e8f0)] bg-white px-3 py-2 text-sm text-slate-700">
            Selected plan interest: <strong>{planHint}</strong>
          </p>
        ) : null}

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
            Company <span className="text-[var(--lcm-danger,#dc2626)]">*</span>
            <input
              id="demo-company"
              className={fieldClass(Boolean(fieldErrors.companyName))}
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              onFocus={onFormInteraction}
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
            Contact name <span className="text-[var(--lcm-danger,#dc2626)]">*</span>
            <input
              id="demo-name"
              className={fieldClass(Boolean(fieldErrors.contactName))}
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              onFocus={onFormInteraction}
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
            Work email <span className="text-[var(--lcm-danger,#dc2626)]">*</span>
            <input
              id="demo-email"
              type="email"
              className={fieldClass(Boolean(fieldErrors.contactEmail))}
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              onFocus={onFormInteraction}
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
              onFocus={onFormInteraction}
              autoComplete="tel"
            />
          </label>
          <label className="block text-sm font-medium">
            Country / region (optional)
            <input
              className={fieldClass(false)}
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              onFocus={onFormInteraction}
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
              onFocus={onFormInteraction}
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
              onFocus={onFormInteraction}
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
              onFocus={onFormInteraction}
            />
          </label>
          <label className="block text-sm font-medium">
            Notes / scope (optional)
            <textarea
              className={fieldClass(false)}
              rows={3}
              value={scopeNote}
              onChange={(e) => setScopeNote(e.target.value)}
              onFocus={onFormInteraction}
            />
          </label>
          <label className="block text-sm font-medium">
            Upload RFP or proposal (optional)
            <input
              type="file"
              className={`${fieldClass(false)} file:mr-3 file:border-0 file:bg-slate-100 file:px-2 file:py-1`}
              accept=".pdf,.doc,.docx,.xlsx"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              onFocus={onFormInteraction}
            />
          </label>
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input
              id="demo-nda"
              type="checkbox"
              className="mt-1"
              checked={ndaAccepted}
              onChange={(e) => setNdaAccepted(e.target.checked)}
              onFocus={onFormInteraction}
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
            {busy ? 'Submitting…' : MARKETING_CTA_PRIMARY}
          </button>
        </form>
      </div>
    </MarketingLayout>
  )
}
