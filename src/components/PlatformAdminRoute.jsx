import { useEffect, useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'
import { toast } from 'sonner'
import { useAppStore } from '../store/useAppStore'
import {
  selectIsAuthenticated,
  selectIsPlatformAdmin,
} from '../utils/authSession'
import { isApiMode } from '../services/apiMode'
import { isMarketingHost } from '../utils/marketingHost'

/**
 * Apex /platform console — requires a verified platform-admin session.
 * Tenant staff sessions must not fall through into the CRM dashboard.
 */
export function PlatformAdminRoute() {
  const isAuthed = useAppStore(selectIsAuthenticated)
  const isPlatformAdmin = useAppStore(selectIsPlatformAdmin)
  const logout = useAppStore((s) => s.logout)
  const location = useLocation()
  const [ready, setReady] = useState(() => !isApiMode())
  const [allowed, setAllowed] = useState(() => !isApiMode() && isAuthed && isPlatformAdmin)

  useEffect(() => {
    let alive = true
    const ac = new AbortController()

    void (async () => {
      if (!isApiMode()) {
        if (!alive) return
        setAllowed(Boolean(isAuthed && isPlatformAdmin))
        setReady(true)
        return
      }

      const ok = await useAppStore.getState().restoreSessionFromCookie({ signal: ac.signal })
      if (!alive) return

      const user = useAppStore.getState().auth?.user
      const platform = Boolean(user?.isPlatformAdmin)

      if (!ok || !user) {
        setAllowed(false)
        setReady(true)
        return
      }

      if (!platform) {
        // Stale tenant cookie on apex must not open CRM via /platform.
        if (isMarketingHost()) {
          try {
            await Promise.resolve(logout())
          } catch {
            /* ignore */
          }
          toast.info('Sign in with a platform admin account to open the console.')
        }
        setAllowed(false)
        setReady(true)
        return
      }

      setAllowed(true)
      setReady(true)
    })()

    return () => {
      alive = false
      ac.abort()
    }
    // Intentionally once per mount / navigation into platform shell.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- gate on location entry
  }, [location.pathname])

  if (!ready) {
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

  if (!allowed) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location, platformRequired: true }}
      />
    )
  }

  return <Outlet />
}
