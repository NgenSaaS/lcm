import { Navigate, Outlet, useLocation } from 'react-router'
import { useAppStore } from '../store/useAppStore'
import { useEffectiveRole } from '../hooks/useEffectiveRole'
import { useIsSuperUser } from '../hooks/useIsSuperUser'
import { canAccessSettings, canAccessBulkImport } from '../utils/permissions'
import { isWorkspacelessPlatformAdmin } from '../utils/authSession'
import { isApiMode } from '../services/apiMode'

/** Renders child routes only if the current user's role is in `roles`. */
export function RoleRoute({ roles }) {
  const user = useAppStore((s) => s.auth.user)
  const location = useLocation()
  const effectiveRole = useEffectiveRole()

  const allowed = Boolean(user?.email && effectiveRole && roles.includes(effectiveRole))

  if (!allowed) {
    return <Navigate to="/dashboard" replace state={{ from: location }} />
  }
  return <Outlet />
}

/** Staff CRM routes — client portal users go to /portal. */
export function StaffOnlyRoute() {
  const user = useAppStore((s) => s.auth.user)
  const location = useLocation()
  if (user?.role === 'client_portal') {
    if (user.mustChangePassword) {
      return <Navigate to="/portal/change-password" replace state={{ from: location }} />
    }
    return <Navigate to="/portal/enquiries" replace state={{ from: location }} />
  }
  if (isApiMode() && isWorkspacelessPlatformAdmin(user)) {
    return <Navigate to="/platform" replace />
  }
  return <Outlet />
}

/** Client portal routes only — others sent to dashboard. */
export function ClientPortalRoute() {
  const user = useAppStore((s) => s.auth.user)
  const location = useLocation()
  if (!user?.role) return <Outlet />
  if (user.role !== 'client_portal') {
    return <Navigate to="/dashboard" replace state={{ from: location }} />
  }
  return <Outlet />
}

/**
 * Blocks pricing-only users from sales pipeline routes (redirect to enquiries).
 */
export function SalesPipelineRoute() {
  const role = useEffectiveRole()
  const location = useLocation()
  if (role === 'pricing') {
    return <Navigate to="/enquiries" replace state={{ from: location }} />
  }
  return <Outlet />
}

/** Settings — management (boss) or super admin only. */
export function SettingsRoute() {
  const role = useEffectiveRole()
  const isSuperUser = useIsSuperUser()
  const location = useLocation()
  if (!canAccessSettings(role, isSuperUser)) {
    return <Navigate to="/dashboard" replace state={{ from: location }} />
  }
  return <Outlet />
}

/** Bulk import — super admin only. */
export function BulkImportRoute() {
  const role = useEffectiveRole()
  const isSuperUser = useIsSuperUser()
  const location = useLocation()
  if (!canAccessBulkImport(role, isSuperUser)) {
    return <Navigate to="/dashboard" replace state={{ from: location }} />
  }
  return <Outlet />
}
