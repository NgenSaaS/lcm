import { useEffect, useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'
import { useAppStore } from '../store/useAppStore'
import { IdleSessionGuard } from './session/IdleSessionGuard'
import { selectIsAuthenticated } from '../utils/authSession'
import { isApiMode } from '../services/apiMode'

/** Hard cap so a hung `/auth/me` or missed persist event cannot freeze the SPA. */
const SESSION_CHECK_MS = 12_000

/**
 * Cookie sessions persist the user profile without a JWT. Prove the cookie via
 * `/auth/me` before mounting the shell. Do **not** wait on Zustand persist
 * hydration — that gate left the UI on “Checking session…” forever when the
 * hydration subscriber never flipped.
 */
export function ProtectedRoute() {
  const isAuthed = useAppStore(selectIsAuthenticated)
  const location = useLocation()
  const [sessionChecked, setSessionChecked] = useState(() => !isApiMode())
  const [sessionOk, setSessionOk] = useState(() => !isApiMode())

  useEffect(() => {
    if (!isApiMode()) {
      setSessionChecked(true)
      setSessionOk(true)
      return undefined
    }

    let alive = true
    const ac = new AbortController()
    const timer = window.setTimeout(() => ac.abort(), SESSION_CHECK_MS)

    void (async () => {
      try {
        const ok = await useAppStore.getState().restoreSessionFromCookie({ signal: ac.signal })
        const user = useAppStore.getState().auth?.user
        const okAuthed = Boolean(ok && selectIsAuthenticated(useAppStore.getState()))
        // #region agent log
        fetch('http://127.0.0.1:7338/ingest/df649b97-c6d1-43b9-a602-67d41f9c9d7a', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Debug-Session-Id': '5c26bc' },
          body: JSON.stringify({
            sessionId: '5c26bc',
            runId: 'pre-fix',
            hypothesisId: 'B',
            location: 'ProtectedRoute.jsx:sessionCheck',
            message: 'session gate result',
            data: {
              restoreOk: Boolean(ok),
              okAuthed,
              hasUser: Boolean(user),
              hasId: Boolean(user?.id),
              hasEmail: Boolean(user?.email),
              path: location.pathname,
            },
            timestamp: Date.now(),
          }),
        }).catch(() => {})
        // #endregion
        if (alive) setSessionOk(okAuthed)
      } catch {
        if (alive) setSessionOk(false)
      } finally {
        window.clearTimeout(timer)
        if (alive) setSessionChecked(true)
      }
    })()

    return () => {
      alive = false
      ac.abort()
      window.clearTimeout(timer)
    }
  }, [])

  if (!sessionChecked) {
    return (
      <div
        className="flex min-h-svh items-center justify-center text-sm"
        style={{ background: 'var(--lcm-bg)', color: 'var(--lcm-text-muted)' }}
        role="status"
        aria-live="polite"
      >
        Checking session…
      </div>
    )
  }

  if (!sessionOk || !isAuthed) {
    return <Navigate to="/login" replace state={{ from: location }} />
  }

  return (
    <>
      <IdleSessionGuard />
      <Outlet />
    </>
  )
}
