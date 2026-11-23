import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'
import {
  apiEndOwnImpersonation,
  apiGetActiveImpersonation,
  apiStartImpersonation,
} from '../../services/crmApi'
import { IMPERSONATION_PATH } from '../../services/impersonation'

function detail(e, fallback) {
  const d = e?.response?.data?.detail
  return typeof d === 'string' ? d : e?.message || fallback
}

/** Who a super admin may impersonate from the Users list. */
export function canImpersonateRow(row, me) {
  if (!row || !me?.id || row.id === me.id) return false
  if (!(me.role === 'admin' && me.isSuperUser) || me.impersonation) return false
  return row.role !== 'client_portal'
}

/**
 * Confirm, then open the user's session in a new tab. The tab is opened during the click (so
 * pop-up blockers allow it) and pointed at the one-time hand-off link once the server answers.
 */
export function ImpersonateDialog({ user, onClose, onStarted }) {
  const [busy, setBusy] = useState(false)
  if (!user) return null
  const name = user.name || user.email

  function start() {
    const tab = window.open('', '_blank')
    if (tab) tab.opener = null
    setBusy(true)
    apiStartImpersonation(user.id)
      .then((res) => {
        const url = `${IMPERSONATION_PATH}#code=${encodeURIComponent(res.handoffCode)}`
        if (tab) tab.location.replace(url)
        else window.open(url, '_blank', 'noopener')
        toast.success(`Opened ${name}'s session in a new tab`)
        onStarted?.(res)
        onClose()
      })
      .catch((e) => {
        tab?.close()
        toast.error(detail(e, 'Could not start impersonation'))
      })
      .finally(() => setBusy(false))
  }

  return (
    <Modal open title={`Impersonate ${name}?`} onClose={onClose}>
      <div className="space-y-3 text-sm">
        <p>
          A new tab opens signed in as <strong>{name}</strong> ({user.role}), so you see exactly what they see. Use it
          for support and debugging only.
        </p>
        <ul className="list-disc space-y-1 pl-5 text-[var(--lcm-text-muted)]">
          <li>Everything you do there is done as {name}, and the start and end are recorded in the audit log under your name.</li>
          <li>You can impersonate one person at a time. Starting this ends any other impersonation you have open.</li>
          <li>It ends when you close it from the banner or sign out in that tab, and after 30 minutes at most.</li>
          <li>Passwords and two-step sign-in cannot be changed while impersonating.</li>
        </ul>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" variant="primary" onClick={start} disabled={busy} data-testid="impersonate-confirm">
            {busy ? 'Opening…' : `Open ${name}'s session`}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/** Strip on the Users page while the super admin has an impersonation open. */
export function ActiveImpersonationNotice({ refreshKey }) {
  const [active, setActive] = useState(null)

  const load = useCallback(() => {
    apiGetActiveImpersonation()
      .then((d) => setActive(d?.active || null))
      .catch(() => setActive(null))
  }, [])

  useEffect(() => {
    load()
    const t = window.setInterval(load, 30_000)
    return () => window.clearInterval(t)
  }, [load, refreshKey])

  if (!active) return null
  const who = active.target?.name || active.target?.email || 'a user'
  return (
    <Alert variant="warning" title={`You are impersonating ${who}`} role="status">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span>That session is open in another tab. End it here when you are done.</span>
        <Button
          type="button"
          variant="outline"
          data-testid="impersonation-end-own"
          onClick={() =>
            apiEndOwnImpersonation()
              .then(() => {
                setActive(null)
                toast.success('Impersonation ended')
              })
              .catch((e) => toast.error(detail(e, 'Could not end impersonation')))
          }
        >
          End impersonation
        </Button>
      </div>
    </Alert>
  )
}
