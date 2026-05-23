import { useMemo } from 'react'
import { useAppStore } from '../store/useAppStore'

/**
 * Prefer role from users JSON (source of truth); fall back to session `auth.user.role`.
 * Fixes legacy sessions missing `role` and keeps RBAC in sync after JSON edits.
 */
export function useEffectiveRole() {
  const user = useAppStore((s) => s.auth.user)
  const users = useAppStore((s) => s.users)

  return useMemo(() => {
    if (!user) return undefined
    const sessionEmail = user.email ? String(user.email).toLowerCase() : ''
    if (users?.length) {
      if (user.id) {
        const byId = users.find((x) => x && x.id === user.id)
        if (byId?.role) return byId.role
      }
      if (sessionEmail) {
        const byEmail = users.find(
          (x) => x?.email && String(x.email).toLowerCase() === sessionEmail,
        )
        if (byEmail?.role) return byEmail.role
      }
    }
    return user.role
  }, [user, users])
}
