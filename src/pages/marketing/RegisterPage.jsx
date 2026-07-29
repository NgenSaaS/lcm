import { useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { apiClient } from '../../services/apiClient'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'

export function RegisterPage() {
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [form, setForm] = useState({
    companyName: '',
    slug: '',
    email: '',
    adminName: '',
    tosAccepted: false,
  })

  async function onSubmit(e) {
    e.preventDefault()
    setBusy(true)
    try {
      await apiClient.post('/api/public/signup', form)
      setDone(true)
      toast.success('Check your email to verify')
    } catch (err) {
      const detail = err?.response?.data?.detail
      toast.error(typeof detail === 'string' ? detail : 'Signup failed')
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="text-xl font-bold">Check your email</h1>
        <p className="mt-2 text-sm text-slate-600">
          We sent a verification link to open your 14-day sandbox. It expires in 48 hours.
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
      <h1 className="mt-3 text-2xl font-bold">Start free trial</h1>
      <p className="mt-1 text-sm text-slate-600">14-day sandbox on our production stack.</p>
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
          Workspace slug
          <Input
            className="mt-1"
            required
            pattern="[a-z0-9][a-z0-9-]*"
            value={form.slug}
            onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase() })}
          />
        </label>
        <label className="block text-xs font-semibold">
          Work email
          <Input
            className="mt-1"
            type="email"
            required
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
        </label>
        <label className="block text-xs font-semibold">
          Your name
          <Input
            className="mt-1"
            value={form.adminName}
            onChange={(e) => setForm({ ...form, adminName: e.target.value })}
          />
        </label>
        <label className="flex items-start gap-2 text-xs text-slate-600">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={form.tosAccepted}
            onChange={(e) => setForm({ ...form, tosAccepted: e.target.checked })}
          />
          I accept the Terms of Service, AUP, and Privacy policy.
        </label>
        <Button type="submit" disabled={busy || !form.tosAccepted} className="w-full">
          {busy ? 'Submitting…' : 'Create trial'}
        </Button>
      </form>
    </div>
  )
}
