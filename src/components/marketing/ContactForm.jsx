import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { apiClient } from '../../services/apiClient'
import { trackContactSubmit, trackFormStart } from '../../utils/marketingAnalytics'
import {
  hasFieldErrors,
  validateContactForm,
} from '../../utils/marketingFormValidation'

const fieldBase =
  'mt-1 w-full border bg-white px-3 py-2 text-sm outline-none focus:border-[var(--lcm-primary,#2563eb)]'

function fieldClass(invalid) {
  return `${fieldBase} ${invalid ? 'border-red-500' : 'border-[var(--lcm-border,#e2e8f0)]'}`
}

/**
 * Public contact form — POST /api/public/contact (manual Platform follow-up).
 */
export function ContactForm({ id = 'contact', className = '' }) {
  const navigate = useNavigate()
  const formStarted = useRef(false)
  const [companyName, setCompanyName] = useState('')
  const [contactName, setContactName] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [message, setMessage] = useState('')
  const [honeypot, setHoneypot] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})

  function onFormInteraction() {
    if (formStarted.current) return
    formStarted.current = true
    trackFormStart('contact')
  }

  async function onSubmit(e) {
    e.preventDefault()
    setError('')
    if (honeypot.trim()) {
      navigate('/thank-you?type=contact')
      return
    }
    const errors = validateContactForm({ companyName, contactName, contactEmail, message })
    setFieldErrors(errors)
    if (hasFieldErrors(errors)) return

    setBusy(true)
    try {
      await apiClient.post('/api/public/contact', {
        companyName: companyName.trim(),
        contactName: contactName.trim(),
        contactEmail: contactEmail.trim(),
        phone: phone.trim() || undefined,
        message: message.trim(),
      })
      trackContactSubmit()
      navigate('/thank-you?type=contact')
    } catch (err) {
      const d = err?.response?.data?.detail
      setError(
        typeof d === 'string'
          ? d
          : `Oops, something went wrong. Please try again or email us at hello@ngensaas.shop.`,
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      id={id}
      onSubmit={onSubmit}
      noValidate
      className={`relative space-y-4 border border-[var(--lcm-border,#e2e8f0)] bg-white p-6 ${className}`}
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
      <p className="text-xs text-slate-500">
        Required fields are marked. We usually reply within one business day.
      </p>
      <label className="block text-sm font-medium">
        Company <span className="text-[var(--lcm-danger,#dc2626)]">*</span>
        <input
          id="contact-company"
          className={fieldClass(Boolean(fieldErrors.companyName))}
          value={companyName}
          onChange={(e) => setCompanyName(e.target.value)}
          onFocus={onFormInteraction}
          autoComplete="organization"
          placeholder="Your freight company"
          aria-invalid={fieldErrors.companyName ? 'true' : undefined}
          aria-describedby={fieldErrors.companyName ? 'contact-company-error' : undefined}
        />
        {fieldErrors.companyName ? (
          <p id="contact-company-error" className="mt-1 text-xs text-[var(--lcm-danger,#dc2626)]">
            {fieldErrors.companyName}
          </p>
        ) : null}
      </label>
      <label className="block text-sm font-medium">
        Your name <span className="text-[var(--lcm-danger,#dc2626)]">*</span>
        <input
          id="contact-name"
          className={fieldClass(Boolean(fieldErrors.contactName))}
          value={contactName}
          onChange={(e) => setContactName(e.target.value)}
          onFocus={onFormInteraction}
          autoComplete="name"
          aria-invalid={fieldErrors.contactName ? 'true' : undefined}
          aria-describedby={fieldErrors.contactName ? 'contact-name-error' : undefined}
        />
        {fieldErrors.contactName ? (
          <p id="contact-name-error" className="mt-1 text-xs text-[var(--lcm-danger,#dc2626)]">
            {fieldErrors.contactName}
          </p>
        ) : null}
      </label>
      <label className="block text-sm font-medium">
        Work email <span className="text-[var(--lcm-danger,#dc2626)]">*</span>
        <input
          id="contact-email"
          type="email"
          className={fieldClass(Boolean(fieldErrors.contactEmail))}
          value={contactEmail}
          onChange={(e) => setContactEmail(e.target.value)}
          onFocus={onFormInteraction}
          autoComplete="email"
          placeholder="name@company.com"
          aria-invalid={fieldErrors.contactEmail ? 'true' : undefined}
          aria-describedby={fieldErrors.contactEmail ? 'contact-email-error' : undefined}
        />
        {fieldErrors.contactEmail ? (
          <p id="contact-email-error" className="mt-1 text-xs text-[var(--lcm-danger,#dc2626)]">
            {fieldErrors.contactEmail}
          </p>
        ) : null}
      </label>
      <label className="block text-sm font-medium">
        Phone <span className="font-normal text-slate-500">(optional)</span>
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
        Message <span className="text-[var(--lcm-danger,#dc2626)]">*</span>
        <textarea
          id="contact-message"
          className={fieldClass(Boolean(fieldErrors.message))}
          rows={4}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onFocus={onFormInteraction}
          placeholder="How can we help?"
          aria-invalid={fieldErrors.message ? 'true' : undefined}
          aria-describedby={fieldErrors.message ? 'contact-message-error' : undefined}
        />
        {fieldErrors.message ? (
          <p id="contact-message-error" className="mt-1 text-xs text-[var(--lcm-danger,#dc2626)]">
            {fieldErrors.message}
          </p>
        ) : null}
      </label>
      <p className="text-xs text-slate-500">
        By submitting you agree to our{' '}
        <Link to="/privacy" className="font-semibold text-[var(--lcm-primary,#2563eb)] underline">
          Privacy Policy
        </Link>
        . Do not send passwords or secrets.
      </p>
      {error ? (
        <p className="text-sm text-[var(--lcm-danger,#dc2626)]" role="alert">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={busy}
        className="w-full bg-[var(--lcm-primary,#2563eb)] px-4 py-3 text-sm font-semibold text-white hover:bg-[var(--lcm-primary-hover,#1d4ed8)] disabled:opacity-60 sm:w-auto"
      >
        {busy ? 'Sending…' : 'Send message'}
      </button>
    </form>
  )
}
