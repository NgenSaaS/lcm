import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAppStore } from '../store/useAppStore'

/** Blocks portal pages until the client user sets a non-expired password. */
export function PortalPasswordGate() {
  const user = useAppStore((s) => s.auth.user)
  const location = useLocation()

  if (user?.role === 'client_portal' && user?.mustChangePassword) {
    return <Navigate to="/portal/change-password" replace state={{ from: location }} />
  }
  return <Outlet />
}
