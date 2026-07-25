import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { isApiMode } from '../../services/apiMode'
import { apiGetPublicBranding } from '../../services/crmApi'
import { normalizeAppBranding } from '../../services/appBranding'
import { useAppStore } from '../../store/useAppStore'
import { selectIsAuthenticated } from '../../utils/authSession'

/** Load server branding on the login / public shell before auth (new browser, private window). */
export function PublicBrandingBootstrap() {
  const isAuthed = useAppStore(selectIsAuthenticated)
  const setAppBranding = useAppStore((s) => s.setAppBranding)
  const navigate = useNavigate()
  const location = useLocation()

  useEffect(() => {
    if (!isApiMode() || isAuthed) return
    if (location.pathname === '/workspace-not-found') return
    let cancelled = false
    void (async () => {
      try {
        const b = await apiGetPublicBranding()
        if (!cancelled) setAppBranding(normalizeAppBranding(b))
      } catch (err) {
        const status = err?.response?.status
        if (status === 404) {
          // Unknown / deleted tenant subdomain — show a dedicated page.
          if (!cancelled) navigate('/workspace-not-found', { replace: true })
          return
        }
        /* keep persisted defaults for other errors */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [isAuthed, setAppBranding, navigate, location.pathname])

  return null
}
