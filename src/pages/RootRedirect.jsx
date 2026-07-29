import { Navigate } from 'react-router-dom'
import { useAppStore } from '../store/useAppStore'
import { selectIsAuthenticated } from '../utils/authSession'
import { LandingPage } from './marketing/LandingPage'

function isMarketingHost() {
  if (typeof window === 'undefined') return false
  const host = window.location.hostname.toLowerCase()
  if (host === 'localhost' || host === '127.0.0.1') return true
  const parts = host.split('.')
  if (parts.length <= 2) return true
  if (parts[0] === 'www') return true
  return false
}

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
