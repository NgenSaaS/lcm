import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAppStore } from '../store/useAppStore'
import { IdleSessionGuard } from './session/IdleSessionGuard'
import { selectIsAuthenticated } from '../utils/authSession'

export function ProtectedRoute() {
  const isAuthed = useAppStore(selectIsAuthenticated)
  const location = useLocation()

  if (!isAuthed) {
    return <Navigate to="/login" replace state={{ from: location }} />
  }

  return (
    <>
      <IdleSessionGuard />
      <Outlet />
    </>
  )
}
