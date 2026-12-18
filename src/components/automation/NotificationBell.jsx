import { useEffect, useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { FaIcon } from '../ui/FaIcon'
import {
  apiListNotifications,
  apiMarkAllNotificationsRead,
  apiMarkNotificationRead,
} from '../../services/automationApi'
import { formatWhen } from '../../pages/automation/automationShared'

/** Only follow in-app links (never an absolute URL from notification data). */
export function safeInternalLink(link) {
  const s = String(link || '')
  return s.startsWith('/') && !s.startsWith('//') ? s : null
}

/** Header bell: unread count + latest notifications (new enquiry drafts, auto-approvals, …). */
export function NotificationBell() {
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const rootRef = useRef(null)
  const panelId = useId()
  const { data } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiListNotifications({ limit: 15 }),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  })
  const unread = data?.unread || 0
  const items = data?.items || []

  useEffect(() => {
    if (!open) return
    const onDoc = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false)
    }
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['notifications'] })

  async function openItem(n) {
    setOpen(false)
    if (!n.readAt) {
      try {
        await apiMarkNotificationRead(n.id)
      } catch {
        /* non-blocking */
      }
      void refresh()
    }
    const to = safeInternalLink(n.link)
    if (to) navigate(to)
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        className="lcm-transition relative flex h-9 w-9 cursor-pointer items-center justify-center border border-[var(--lcm-border)] bg-[var(--lcm-surface)] text-[var(--lcm-text)] hover:bg-[var(--lcm-primary-soft)]"
      >
        <FaIcon icon="bell" aria-hidden />
        {unread ? (
          <span className="absolute -right-1.5 -top-1.5 min-w-[1.25rem] bg-[var(--lcm-danger)] px-1 text-center text-[10px] font-bold leading-5 text-[var(--lcm-danger-contrast)]">
            {unread > 99 ? '99+' : unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          id={panelId}
          role="dialog"
          aria-label="Notifications"
          className="lcm-elev-lg absolute right-0 z-50 mt-2 w-[min(22rem,calc(100vw-2rem))] border border-[var(--lcm-border)] bg-[var(--lcm-surface-elevated)] text-[var(--lcm-text)]"
        >
          <div className="flex items-center justify-between border-b border-[var(--lcm-border)] px-3 py-2">
            <span className="text-sm font-bold">Notifications</span>
            {unread ? (
              <button
                type="button"
                className="cursor-pointer text-xs font-semibold text-[var(--lcm-primary)] hover:underline"
                onClick={async () => {
                  try {
                    await apiMarkAllNotificationsRead()
                  } finally {
                    void refresh()
                  }
                }}
              >
                Mark all read
              </button>
            ) : null}
          </div>
          {items.length ? (
            <ul className="max-h-96 divide-y divide-[var(--lcm-border)] overflow-y-auto">
              {items.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => void openItem(n)}
                    className={`block w-full cursor-pointer px-3 py-2 text-left text-sm hover:bg-[var(--lcm-primary-soft)] ${n.readAt ? 'opacity-70' : ''}`}
                  >
                    <span className="flex items-start gap-2">
                      {!n.readAt ? (
                        <span className="mt-1.5 h-2 w-2 shrink-0 bg-[var(--lcm-primary)]" aria-label="Unread" />
                      ) : null}
                      <span className="min-w-0">
                        <span className="block font-semibold">{n.title}</span>
                        {n.body ? <span className="line-clamp-2 block text-xs text-[var(--lcm-text-muted)]">{n.body}</span> : null}
                        <span className="block text-[11px] text-[var(--lcm-text-muted)]">{formatWhen(n.createdAt)}</span>
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-3 py-6 text-center text-sm text-[var(--lcm-text-muted)]">You are all caught up.</p>
          )}
        </div>
      ) : null}
    </div>
  )
}
