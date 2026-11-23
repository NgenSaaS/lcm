import { useEffect, useState } from 'react'
import { useAppStore } from '../../store/useAppStore'
import { apiEndImpersonation } from '../../services/crmApi'
import { showImpersonationEnded } from '../../services/impersonation'

function minutesLeft(expiresAt) {
  const t = Date.parse(expiresAt || '')
  if (!Number.isFinite(t)) return null
  return Math.max(0, Math.ceil((t - Date.now()) / 60_000))
}

/** Always-visible strip in an impersonation tab: who you are acting as, and a way out. */
export function ImpersonationBanner() {
  const user = useAppStore((s) => s.auth?.user)
  const imp = user?.impersonation
  const [left, setLeft] = useState(() => minutesLeft(imp?.expiresAt))

  useEffect(() => {
    if (!imp) return undefined
    const tick = () => {
      const m = minutesLeft(imp.expiresAt)
      setLeft(m)
      if (m === 0) showImpersonationEnded('expired')
    }
    tick()
    const t = window.setInterval(tick, 20_000)
    return () => window.clearInterval(t)
  }, [imp])

  if (!imp) return null
  const actor = imp.actorName || imp.actorEmail || 'a super admin'
  return (
    <div
      role="status"
      data-testid="impersonation-banner"
      className="sticky top-0 z-[60] flex flex-wrap items-center justify-between gap-2 border-b border-[var(--lcm-danger)] bg-[var(--lcm-danger-soft)] px-4 py-2 text-sm text-[var(--lcm-danger-ink)]"
    >
      <span>
        Viewing as <strong>{user.name || user.email}</strong> ({user.role}) — impersonated by {actor}.
        {left != null ? ` Ends in ${left} min.` : ''}
      </span>
      <button
        type="button"
        data-testid="impersonation-end"
        className="border border-[var(--lcm-danger)] bg-[var(--lcm-surface)] px-3 py-1 text-xs font-medium text-[var(--lcm-danger-ink)] hover:bg-[var(--lcm-danger)] hover:text-[var(--lcm-danger-contrast)]"
        onClick={() => {
          void apiEndImpersonation()
            .catch(() => {})
            .finally(() => showImpersonationEnded('ended'))
        }}
      >
        End impersonation
      </button>
    </div>
  )
}
