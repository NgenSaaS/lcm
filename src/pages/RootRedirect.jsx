import { Navigate } from 'react-router'
import { useAppStore } from '../store/useAppStore'
import { selectIsAuthenticated } from '../utils/authSession'
import { isMarketingHost } from '../utils/marketingHost'
import { LandingPage } from './marketing/LandingPage'

export function RootRedirect() {
  const isAuthed = useAppStore(selectIsAuthenticated)
  const role = useAppStore((s) => s.auth.user?.role)
  const isPlatformAdmin = useAppStore((s) => Boolean(s.auth.user?.isPlatformAdmin))

  if (!isAuthed) {
    if (isMarketingHost()) return <LandingPage />
    return <Navigate to="/login" replace />
  }
  if (isPlatformAdmin) return <Navigate to="/platform" replace />
  if (role === 'client_portal') {
    const must = useAppStore.getState().auth.user?.mustChangePassword
    return <Navigate to={must ? '/portal/change-password' : '/portal/enquiries'} replace />
  }
  return <Navigate to="/dashboard" replace />
}
