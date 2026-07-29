import { useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { apiClient } from '../../services/apiClient'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'

export function RequestAuditPage() {
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [form, setForm] = useState({
    companyName: '',
    contactName: '',
    contactEmail: '',
    rfpDeadline: '',
    scopeNote: '',
    ndaAccepted: false,
  })

  async function onSubmit(e) {
    e.preventDefault()
    setBusy(true)
    try {
      await apiClient.post('/api/public/audit-requests', form)
      setDone(true)
      toast.success('Request submitted')
    } catch (err) {
      const detail = err?.response?.data?.detail
      toast.error(typeof detail === 'string' ? detail : 'Request failed')
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="text-xl font-bold">Request received</h1>
        <p className="mt-2 text-sm text-slate-600">
          We will review and email you within one business day.
        </p>
        <Link to="/" className="mt-6 inline-block text-sm font-semibold text-blue-600">
          Back to home
        </Link>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <Link to="/" className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        ← Logistics CRM
      </Link>
      <h1 className="mt-3 text-2xl font-bold">Request audit box</h1>
      <p className="mt-1 text-sm text-slate-600">
        30-day diligence workspace after platform approval. Not a SOC certification.
      </p>
      <form className="mt-6 space-y-3" onSubmit={onSubmit}>
        <label className="block text-xs font-semibold">
          Company
          <Input
            className="mt-1"
            required
            value={form.companyName}
            onChange={(e) => setForm({ ...form, companyName: e.target.value })}
          />
        </label>
        <label className="block text-xs font-semibold">
          Contact name
          <Input
            className="mt-1"
            required
            value={form.contactName}
            onChange={(e) => setForm({ ...form, contactName: e.target.value })}
          />
        </label>
        <label className="block text-xs font-semibold">
          Contact email
          <Input
            className="mt-1"
            type="email"
            required
            value={form.contactEmail}
            onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
          />
        </label>
        <label className="block text-xs font-semibold">
          RFP deadline
          <Input
            className="mt-1"
            value={form.rfpDeadline}
            onChange={(e) => setForm({ ...form, rfpDeadline: e.target.value })}
          />
        </label>
        <label className="block text-xs font-semibold">
          Scope note
          <textarea
            className="mt-1 w-full border border-slate-300 px-3 py-2 text-sm"
            rows={3}
            value={form.scopeNote}
            onChange={(e) => setForm({ ...form, scopeNote: e.target.value })}
          />
        </label>
        <label className="flex items-start gap-2 text-xs text-slate-600">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={form.ndaAccepted}
            onChange={(e) => setForm({ ...form, ndaAccepted: e.target.checked })}
          />
          I acknowledge an NDA may be required before the audit box is provisioned.
        </label>
        <Button type="submit" disabled={busy || !form.ndaAccepted} className="w-full">
          {busy ? 'Submitting…' : 'Submit request'}
        </Button>
      </form>
    </div>
  )
}
