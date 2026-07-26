import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { useAppStore } from '../store/useAppStore'
import { selectEnabledModules } from '../utils/authSession'
import { isModuleEnabled, moduleForPath } from '../utils/tenantModules'

/**
 * Blocks deep-links to disabled tenant modules and redirects to dashboard.
 */
export function ModuleRoute({ module: moduleCode }) {
  const location = useLocation()
  const enabledModules = useAppStore(selectEnabledModules)
  const code = moduleCode || moduleForPath(location.pathname)
  const allowed = isModuleEnabled(enabledModules, code)
  const toasted = useRef(false)

  useEffect(() => {
    if (!allowed && code && !toasted.current) {
      toasted.current = true
      toast.error('This module is disabled for your workspace.')
    }
  }, [allowed, code])

  if (!allowed && code) {
    return <Navigate to="/dashboard" replace />
  }
  return <Outlet />
}

/** Portal: if client_portal is off, send users to login with a message. */
export function PortalModuleGate({ children }) {
  const enabledModules = useAppStore(selectEnabledModules)
  const toasted = useRef(false)
  const allowed = isModuleEnabled(enabledModules, 'client_portal')

  useEffect(() => {
    if (!allowed && !toasted.current) {
      toasted.current = true
      toast.error('Client portal is disabled for this workspace.')
    }
  }, [allowed])

  if (!allowed) {
    return <Navigate to="/login" replace />
  }
  return children
}
