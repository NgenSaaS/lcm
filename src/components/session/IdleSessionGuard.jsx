import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'
import { useAppStore } from '../../store/useAppStore'
import { selectIsAuthenticated } from '../../utils/authSession'
import {
  LAST_ACTIVITY_STORAGE_KEY,
  clearLastActivityAt,
  getSessionIdleConfig,
  isIdleExpired,
  readLastActivityAt,
  secondsUntilIdleLogout,
  shouldShowIdleWarning,
  writeLastActivityAt,
} from '../../services/sessionIdle'

const ACTIVITY_EVENTS = ['mousedown', 'keydown', 'scroll', 'touchstart', 'click']
const CHECK_INTERVAL_MS = 15_000
const MOUSEMOVE_THROTTLE_MS = 1_000

/**
 * Logs the user out after configured idle time (default 30 min).
 * Shows a warning modal shortly before logout (default 2 min).
 * Syncs last activity across browser tabs via localStorage.
 */
export function IdleSessionGuard() {
  const isAuthed = useAppStore(selectIsAuthenticated)
  const logout = useAppStore((s) => s.logout)
  const navigate = useNavigate()

  const config = getSessionIdleConfig()
  const [warnOpen, setWarnOpen] = useState(false)
  const [secondsLeft, setSecondsLeft] = useState(config.warnMinutes * 60)

  const lastBumpRef = useRef(0)
  const loggingOutRef = useRef(false)

  const bumpActivity = useCallback(() => {
    writeLastActivityAt(Date.now())
    setWarnOpen(false)
  }, [])

  const performIdleLogout = useCallback(() => {
    if (loggingOutRef.current) return
    loggingOutRef.current = true
    setWarnOpen(false)
    clearLastActivityAt()
    logout()
    toast.info('You were signed out after a period of inactivity.', { duration: 8000 })
    navigate('/login?reason=idle', { replace: true })
  }, [logout, navigate])

  useEffect(() => {
    if (!isAuthed) {
      setWarnOpen(false)
      loggingOutRef.current = false
      return undefined
    }

    writeLastActivityAt(Date.now())
    loggingOutRef.current = false

    function onActivity() {
      bumpActivity()
    }

    function onMouseMove() {
      const now = Date.now()
      if (now - lastBumpRef.current < MOUSEMOVE_THROTTLE_MS) return
      lastBumpRef.current = now
      bumpActivity()
    }

    function onStorage(ev) {
      if (ev.key !== LAST_ACTIVITY_STORAGE_KEY) return
      const last = readLastActivityAt()
      if (isIdleExpired(last)) {
        performIdleLogout()
        return
      }
      if (!shouldShowIdleWarning(last)) {
        setWarnOpen(false)
      }
    }

    function onVisibilityChange() {
      if (document.visibilityState !== 'visible') return
      const last = readLastActivityAt()
      if (isIdleExpired(last)) {
        performIdleLogout()
      }
    }

    for (const ev of ACTIVITY_EVENTS) {
      window.addEventListener(ev, onActivity, { passive: true })
    }
    window.addEventListener('mousemove', onMouseMove, { passive: true })
    window.addEventListener('storage', onStorage)
    document.addEventListener('visibilitychange', onVisibilityChange)

    const tick = window.setInterval(() => {
      const last = readLastActivityAt()
      if (isIdleExpired(last)) {
        performIdleLogout()
        return
      }
      if (shouldShowIdleWarning(last)) {
        setSecondsLeft(secondsUntilIdleLogout(last))
        setWarnOpen(true)
      } else {
        setWarnOpen(false)
      }
    }, CHECK_INTERVAL_MS)

    return () => {
      for (const ev of ACTIVITY_EVENTS) {
        window.removeEventListener(ev, onActivity)
      }
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('storage', onStorage)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.clearInterval(tick)
    }
  }, [isAuthed, bumpActivity, performIdleLogout])

  useEffect(() => {
    if (!isAuthed || !warnOpen) return undefined
    const update = () => setSecondsLeft(secondsUntilIdleLogout(readLastActivityAt()))
    update()
    const id = window.setInterval(update, 1000)
    return () => window.clearInterval(id)
  }, [isAuthed, warnOpen])

  if (!isAuthed) return null

  return (
    <Modal open={warnOpen} onClose={bumpActivity} title="Session expiring soon">
      <div className="space-y-4 text-sm text-slate-600 dark:text-slate-300">
        <p>
          You have been inactive for a while. For security, you will be signed out automatically in{' '}
          <strong className="tabular-nums text-slate-900 dark:text-white">{secondsLeft}</strong> second
          {secondsLeft === 1 ? '' : 's'}.
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Standard idle timeout is {config.idleMinutes} minutes. Move the mouse, press a key, or click below to stay
          signed in.
        </p>
        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-700">
          <Button type="button" variant="ghost" onClick={performIdleLogout}>
            Sign out now
          </Button>
          <Button type="button" variant="primary" onClick={bumpActivity}>
            Stay signed in
          </Button>
        </div>
      </div>
    </Modal>
  )
}
