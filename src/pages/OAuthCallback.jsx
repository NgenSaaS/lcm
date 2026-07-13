import { useEffect, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { useAppStore } from '../store/useAppStore'
import * as crmApi from '../services/crmApi'
import { isApiMode } from '../services/apiMode'

/** Completes OAuth SSO after redirect from Google / Microsoft. */
export function OAuthCallbackPage() {
  const [searchParams] = useSearchParams()
  const completeOAuthLogin = useAppStore((s) => s.completeOAuthLogin)
  const token = useAppStore((s) => s.auth.token)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!isApiMode()) {
      setFailed(true)
      return
    }
    const code = searchParams.get('exchange_code')
    if (!code) {
      setFailed(true)
      toast.error('OAuth sign-in did not complete. Try again.')
      return
    }
    let cancelled = false
    ;(async () => {
      try {
        const data = await crmApi.apiOAuthExchange(code)
        const access = data.accessToken ?? data.access_token
        const refresh = data.refreshToken ?? data.refresh_token
        const res = await completeOAuthLogin(access, refresh)
        if (cancelled) return
        if (!res.ok) {
          setFailed(true)
          toast.error(res.error || 'Sign-in failed')
          return
        }
        toast.success('Signed in successfully')
      } catch (e) {
        if (!cancelled) {
          setFailed(true)
          toast.error(e?.response?.data?.detail || e?.message || 'OAuth sign-in failed')
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [searchParams, completeOAuthLogin])

  if (token) {
    return <Navigate to="/dashboard" replace />
  }
  if (failed) {
    return <Navigate to="/login" replace />
  }
  return (
    <div className="flex min-h-svh items-center justify-center bg-slate-50 text-sm text-slate-600">
      Completing sign-in…
    </div>
  )
}
