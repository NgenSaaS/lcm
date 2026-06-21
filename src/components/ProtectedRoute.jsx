import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAppStore } from '../store/useAppStore'
import { IdleSessionGuard } from './session/IdleSessionGuard'

export function ProtectedRoute() {
  const token = useAppStore((s) => s.auth.token)
  const location = useLocation()

  if (!token) {
    return <Navigate to="/login" replace state={{ from: location }} />
  }

  return (
    <>
      <IdleSessionGuard />
      <Outlet />
    </>
  )
}
