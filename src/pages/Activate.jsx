import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { apiActivateInvite } from '../services/crmApi'
import { Card } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { toast } from 'sonner'

/** Accept a staff invite token and set password. */
export function ActivatePage() {
  const [params] = useSearchParams()
  const token = (params.get('token') || '').trim()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  useEffect(() => {
    document.title = 'Activate account'
  }, [])

  async function onSubmit(e) {
    e.preventDefault()
    if (!token) {
      toast.error('Missing invite token')
      return
    }
    setBusy(true)
    try {
      await apiActivateInvite({ token, password, name })
      setDone(true)
      toast.success('Account activated — you can sign in')
    } catch (err) {
      const d = err?.response?.data?.detail
      toast.error(typeof d === 'string' ? d : err?.message || 'Activation failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 dark:bg-slate-950">
      <Card className="w-full max-w-md p-6" title="Activate your account">
        {done ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Your account is ready.{' '}
            <Link className="text-[var(--color-va-blue)] underline" to="/login">
              Sign in
            </Link>
          </p>
        ) : (
          <form className="space-y-4" onSubmit={onSubmit}>
            <p className="text-sm text-slate-500">Set a password to finish joining this workspace.</p>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Name (optional)</label>
              <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Password</label>
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                required
                minLength={12}
              />
            </div>
            <Button type="submit" variant="primary" disabled={busy || !token}>
              {busy ? 'Activating…' : 'Activate'}
            </Button>
          </form>
        )}
      </Card>
    </div>
  )
}
