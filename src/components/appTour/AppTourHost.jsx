import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useAppStore } from '../../store/useAppStore'
import { useEffectiveRole } from '../../hooks/useEffectiveRole'
import { AppTour } from './AppTour'
import {
  APP_TOUR_START_EVENT,
  isTourCompletedForRole,
} from '../../services/appTour/tourStorage'
import { selectIsAuthenticated } from '../../utils/authSession'

export function AppTourHost() {
  const isAuthed = useAppStore(selectIsAuthenticated)
  const appTourEnabled = useAppStore((s) => s.appTourEnabled)
  const role = useEffectiveRole()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const autoStartAttemptedRef = useRef(false)

  useEffect(() => {
    if (!isAuthed) autoStartAttemptedRef.current = false
  }, [isAuthed])

  useEffect(() => {
    if (!isAuthed || !appTourEnabled || !role) return
    if (location.pathname === '/login' || location.pathname.startsWith('/q/')) return
    if (autoStartAttemptedRef.current) return
    if (isTourCompletedForRole(role)) {
      autoStartAttemptedRef.current = true
      return
    }
    autoStartAttemptedRef.current = true
    const t = window.setTimeout(() => setOpen(true), 900)
    return () => window.clearTimeout(t)
  }, [isAuthed, appTourEnabled, role, location.pathname])

  useEffect(() => {
    function onStart() {
      if (!isAuthed || !appTourEnabled || !role) return
      setOpen(true)
    }
    window.addEventListener(APP_TOUR_START_EVENT, onStart)
    return () => window.removeEventListener(APP_TOUR_START_EVENT, onStart)
  }, [isAuthed, appTourEnabled, role])

  if (!isAuthed || !appTourEnabled) return null

  return <AppTour role={role} open={open} onClose={() => setOpen(false)} />
}
