import { useState } from 'react'
import { apiClient } from '../../services/apiClient'
import { trackContactSubmit } from '../../utils/marketingAnalytics'

const field =
  'mt-1 w-full border border-[var(--lcm-border,#e2e8f0)] bg-white px-3 py-2 text-sm outline-none focus:border-[var(--lcm-primary,#2563eb)]'

/**
 * Public contact form — POST /api/public/contact (manual Platform follow-up).
 */
export function ContactForm({ id = 'contact', className = '' }) {
  const [companyName, setCompanyName] = useState('')
  const [contactName, setContactName] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [message, setMessage] = useState('')
  const [honeypot, setHoneypot] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')

  async function onSubmit(e) {
    e.preventDefault()
    setError('')
    if (honeypot.trim()) {
      setDone(true)
      return
    }
    if (!contactEmail.trim().includes('@')) {
      setError('Please enter your work email.')
      return
    }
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
      setDone(true)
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

  if (done) {
    return (
      <div
        id={id}
        className={`border border-[var(--lcm-border,#e2e8f0)] bg-white p-6 text-sm ${className}`}
      >
        <p className="font-semibold text-[var(--lcm-primary,#2563eb)]">Message received</p>
        <p className="mt-2 text-slate-600">
          Thanks — our team will follow up by email, usually within one business day. For a guided
          trial, you can also{' '}
          <a href="/request-demo" className="text-[var(--lcm-primary,#2563eb)] underline">
            schedule a free demo
          </a>
          .
        </p>
      </div>
    )
  }

  return (
    <form
      id={id}
      onSubmit={onSubmit}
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
      <label className="block text-sm font-medium">
        Company
        <input
          className={field}
          required
          value={companyName}
          onChange={(e) => setCompanyName(e.target.value)}
          autoComplete="organization"
          placeholder="Your freight company"
        />
      </label>
      <label className="block text-sm font-medium">
        Your name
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
          placeholder="name@company.com"
        />
      </label>
      <label className="block text-sm font-medium">
        Phone <span className="font-normal text-slate-500">(optional)</span>
        <input
          type="tel"
          className={field}
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          autoComplete="tel"
        />
      </label>
      <label className="block text-sm font-medium">
        Message
        <textarea
          className={field}
          rows={4}
          required
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="How can we help?"
        />
      </label>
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
