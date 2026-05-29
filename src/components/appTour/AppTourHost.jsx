import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useAppStore } from '../../store/useAppStore'
import { useEffectiveRole } from '../../hooks/useEffectiveRole'
import { AppTour } from './AppTour'
import {
  APP_TOUR_START_EVENT,
  isTourCompletedForRole,
} from '../../services/appTour/tourStorage'

export function AppTourHost() {
  const token = useAppStore((s) => s.auth.token)
  const appTourEnabled = useAppStore((s) => s.appTourEnabled)
  const role = useEffectiveRole()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const autoStartAttemptedRef = useRef(false)

  useEffect(() => {
    if (!token) autoStartAttemptedRef.current = false
  }, [token])

  useEffect(() => {
    if (!token || !appTourEnabled || !role) return
    if (location.pathname === '/login' || location.pathname.startsWith('/q/')) return
    if (autoStartAttemptedRef.current) return
    if (isTourCompletedForRole(role)) {
      autoStartAttemptedRef.current = true
      return
    }
    autoStartAttemptedRef.current = true
    const t = window.setTimeout(() => setOpen(true), 900)
    return () => window.clearTimeout(t)
  }, [token, appTourEnabled, role, location.pathname])

  useEffect(() => {
    function onStart() {
      if (!token || !appTourEnabled || !role) return
      setOpen(true)
    }
    window.addEventListener(APP_TOUR_START_EVENT, onStart)
    return () => window.removeEventListener(APP_TOUR_START_EVENT, onStart)
  }, [token, appTourEnabled, role])

  if (!token || !appTourEnabled) return null

  return <AppTour role={role} open={open} onClose={() => setOpen(false)} />
}
