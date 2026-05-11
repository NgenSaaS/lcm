import { Navigate } from 'react-router-dom'
import { useAppStore } from '../store/useAppStore'

export function RootRedirect() {
  const token = useAppStore((s) => s.auth.token)
  const role = useAppStore((s) => s.auth.user?.role)
  if (!token) return <Navigate to="/login" replace />
  if (role === 'client_portal') return <Navigate to="/portal/shipments" replace />
  return <Navigate to="/dashboard" replace />
}
