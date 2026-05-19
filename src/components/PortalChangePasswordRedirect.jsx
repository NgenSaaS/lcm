import { Navigate } from 'react-router-dom'
import { useAppStore } from '../store/useAppStore'

/** On change-password page — skip if password is already current. */
export function PortalChangePasswordRedirect({ children }) {
  const user = useAppStore((s) => s.auth.user)
  if (user?.role === 'client_portal' && !user?.mustChangePassword) {
    return <Navigate to="/portal/enquiries" replace />
  }
  return children
}
