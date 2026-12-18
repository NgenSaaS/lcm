import { useState } from 'react'
import { apiClient } from '../services/apiClient'
import { isApiMode } from '../services/apiMode'
import { useEffectiveRole } from '../hooks/useEffectiveRole'
import { useIsSuperUser } from '../hooks/useIsSuperUser'
import { canEditSettings } from '../utils/permissions'
import { useAppStore } from '../store/useAppStore'
import { Button } from './ui/Button'
import { Alert } from './ui/Alert'

const DISMISS_KEY = 'lcm_nps_dismissed_quarter'
const FIRST_SEEN_PREFIX = 'lcm_first_seen:'
const DAY_MS = 24 * 60 * 60 * 1000
const SCORES = Array.from({ length: 11 }, (_, i) => i)

function safeGet(key) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function safeSet(key, value) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* storage unavailable */
  }
}

/** True once this person has been using the workspace on this device for a day. */
function pastFirstDay(userId) {
  if (!userId) return false
  const key = `${FIRST_SEEN_PREFIX}${userId}`
  const seen = Number(safeGet(key))
  if (!seen) {
    safeSet(key, String(Date.now()))
    return false
  }
  return Date.now() - seen >= DAY_MS
}

/**
 * Quarterly "would you recommend us" question (UX-09): starts with no score chosen,
 * never shows on someone's first day, and waits while another banner is on screen.
 *
 * @param {{ suppressed?: boolean }} props  true while another banner is showing
 */
export function NpsBanner({ suppressed = false } = {}) {
  const role = useEffectiveRole()
  const isSuper = useIsSuperUser()
  const userId = useAppStore((s) => s.auth.user?.id)
  const can = canEditSettings(role, isSuper)
  const [score, setScore] = useState(null)
  const [open, setOpen] = useState(() => {
    if (!isApiMode() || typeof localStorage === 'undefined') return false
    return safeGet(DISMISS_KEY) !== quarterKey()
  })
  const [sent, setSent] = useState(false)
  const [eligible] = useState(() => pastFirstDay(userId))

  if (!isApiMode() || !can || !open || sent || suppressed || !eligible) return null

  return (
    <Alert
      variant="info"
      className="mb-4"
      title="How likely are you to recommend this workspace to a colleague?"
      onDismiss={() => {
        safeSet(DISMISS_KEY, quarterKey())
        setOpen(false)
      }}
    >
      <div className="mt-2 space-y-2">
        <div role="radiogroup" aria-label="Score from 0 (not likely) to 10 (very likely)" className="flex flex-wrap gap-1">
          {SCORES.map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={score === n}
              onClick={() => setScore(n)}
              className={`lcm-transition h-10 w-10 border text-sm font-semibold ${
                score === n
                  ? 'border-[var(--lcm-primary)] bg-[var(--lcm-primary)] text-[var(--lcm-primary-contrast)]'
                  : 'border-[var(--lcm-border-strong)] bg-[var(--lcm-surface)] text-[var(--lcm-text)] hover:border-[var(--lcm-primary)]'
              }`}
            >
              {n}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--lcm-text-muted)]">
          <span>0 = not likely · 10 = very likely</span>
          <Button
            type="button"
            variant="primary"
            disabled={score == null}
            onClick={() => {
              void (async () => {
                try {
                  await apiClient.post('/api/app/nps', { score })
                  setSent(true)
                  safeSet(DISMISS_KEY, quarterKey())
                } catch {
                  /* ignore */
                }
              })()
            }}
          >
            Send
          </Button>
        </div>
      </div>
    </Alert>
  )
}

function quarterKey() {
  const d = new Date()
  return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`
}
