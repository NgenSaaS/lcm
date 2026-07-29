import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { apiClient } from '../../services/apiClient'
import { Button } from '../../components/ui/Button'

export function VerifyEmailPage() {
  const [params] = useSearchParams()
  const token = params.get('token') || ''
  const [state, setState] = useState({ status: 'idle', result: null, error: null })

  useEffect(() => {
    if (!token) {
      setState({ status: 'error', result: null, error: 'Missing verification token' })
      return
    }
    let cancelled = false
    ;(async () => {
      setState({ status: 'loading', result: null, error: null })
      try {
        const { data } = await apiClient.post('/api/public/signup/verify', { token })
        if (!cancelled) setState({ status: 'ok', result: data, error: null })
      } catch (err) {
        const detail = err?.response?.data?.detail
        if (!cancelled) {
          setState({
            status: 'error',
            result: null,
            error: typeof detail === 'string' ? detail : 'Verification failed',
          })
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [token])

  if (state.status === 'loading' || state.status === 'idle') {
    return <p className="px-4 py-16 text-center text-sm text-slate-600">Opening your workspace…</p>
  }

  if (state.status === 'error') {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="text-xl font-bold">Could not verify</h1>
        <p className="mt-2 text-sm text-slate-600">{state.error}</p>
        <Link to="/register" className="mt-4 inline-block text-sm font-semibold text-blue-600">
          Try again
        </Link>
      </div>
    )
  }

  const r = state.result
  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <h1 className="text-xl font-bold">Trial workspace ready</h1>
      <p className="mt-2 text-sm text-slate-600">
        Sign in at your tenant URL. Change the temporary password on first login.
      </p>
      <dl className="mt-4 space-y-2 border border-slate-200 bg-slate-50 p-4 text-sm">
        <div>
          <dt className="text-xs font-semibold uppercase text-slate-500">Email</dt>
          <dd>{r.adminEmail}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase text-slate-500">Temporary password</dt>
          <dd className="font-mono">{r.temporaryPassword}</dd>
        </div>
      </dl>
      <Button className="mt-4 w-full" onClick={() => window.location.assign(r.loginUrl)}>
        Go to login
      </Button>
    </div>
  )
}
