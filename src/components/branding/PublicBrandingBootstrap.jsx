import { useEffect } from 'react'
import { isApiMode } from '../../services/apiMode'
import { apiGetPublicBranding } from '../../services/crmApi'
import { normalizeAppBranding } from '../../services/appBranding'
import { useAppStore } from '../../store/useAppStore'
import { selectIsAuthenticated } from '../../utils/authSession'

/** Load server branding on the login / public shell before auth (new browser, private window). */
export function PublicBrandingBootstrap() {
  const isAuthed = useAppStore(selectIsAuthenticated)
  const setAppBranding = useAppStore((s) => s.setAppBranding)

  useEffect(() => {
    if (!isApiMode() || isAuthed) return
    let cancelled = false
    void (async () => {
      try {
        const b = await apiGetPublicBranding()
        if (!cancelled) setAppBranding(normalizeAppBranding(b))
      } catch {
        /* keep persisted defaults */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [isAuthed, setAppBranding])

  return null
}
