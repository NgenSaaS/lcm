import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { Alert } from '../components/ui/Alert'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { apiExchangeImpersonation } from '../services/crmApi'
import { clearImpersonation, setImpersonation } from '../services/impersonation'
import { useAppStore } from '../store/useAppStore'

const ENDED_TEXT = {
  ended: 'The impersonation has ended.',
  expired: 'The impersonation has ended or expired.',
}

/**
 * Landing page of an impersonation tab: swaps the one-time code in the URL fragment for this
 * tab's own short-lived session, then opens the CRM as that user. Also the "ended" screen.
 */
export function ImpersonatePage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const restore = useAppStore((s) => s.restoreSessionFromCookie)
  const ended = params.get('ended')
  const [error, setError] = useState(null)
  const started = useRef(false)

  useEffect(() => {
    if (ended || started.current) return
    started.current = true
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const code = hash.get('code')
    // Drop the code from the address bar and history straight away.
    window.history.replaceState(null, '', window.location.pathname)
    if (!code) {
      setError('This impersonation link is missing its code. Start again from the Users page.')
      return
    }
    apiExchangeImpersonation(code)
      .then(async (res) => {
        setImpersonation({
          token: res.accessToken,
          expiresAt: res.expiresAt,
          impersonationId: res.impersonationId,
          user: res.user,
        })
        const ok = await restore()
        if (!ok) throw new Error('Could not open the session')
        navigate('/dashboard', { replace: true })
      })
      .catch((e) => {
        clearImpersonation()
        const d = e?.response?.data?.detail
        setError(typeof d === 'string' ? d : e?.message || 'Could not open the session')
      })
  }, [ended, navigate, restore])

  return (
    <div className="mx-auto flex min-h-screen max-w-lg items-center px-4">
      <Card title={ended ? 'Impersonation ended' : 'Opening session…'} className="w-full">
        {ended ? (
          <div className="space-y-4 text-sm" data-testid="impersonation-ended">
            <p>{ENDED_TEXT[ended] || ENDED_TEXT.ended} You can close this tab.</p>
            <Button type="button" variant="primary" onClick={() => window.close()}>
              Close tab
            </Button>
          </div>
        ) : error ? (
          <Alert variant="error" title="Could not open the session" role="alert">
            {error}
          </Alert>
        ) : (
          <p className="text-sm text-[var(--lcm-text-muted)]">Signing in as the selected user…</p>
        )}
      </Card>
    </div>
  )
}
