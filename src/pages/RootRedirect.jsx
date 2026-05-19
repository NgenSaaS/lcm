import { Navigate } from 'react-router-dom'
import { useAppStore } from '../store/useAppStore'

export function RootRedirect() {
  const token = useAppStore((s) => s.auth.token)
  const role = useAppStore((s) => s.auth.user?.role)
  if (!token) return <Navigate to="/login" replace />
  if (role === 'client_portal') {
    const must = useAppStore.getState().auth.user?.mustChangePassword
    return <Navigate to={must ? '/portal/change-password' : '/portal/enquiries'} replace />
  }
  return <Navigate to="/dashboard" replace />
}
