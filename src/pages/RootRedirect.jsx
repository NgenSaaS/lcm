import { Navigate } from 'react-router-dom'
import { useAppStore } from '../store/useAppStore'
import { selectIsAuthenticated } from '../utils/authSession'

export function RootRedirect() {
  const isAuthed = useAppStore(selectIsAuthenticated)
  const role = useAppStore((s) => s.auth.user?.role)
  if (!isAuthed) return <Navigate to="/login" replace />
  if (role === 'client_portal') {
    const must = useAppStore.getState().auth.user?.mustChangePassword
    return <Navigate to={must ? '/portal/change-password' : '/portal/enquiries'} replace />
  }
  return <Navigate to="/dashboard" replace />
}
