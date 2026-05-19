import { useMemo } from 'react'
import { useAppStore } from '../store/useAppStore'

/**
 * Resolve super-user flag from users list (source of truth) or session.
 * Only meaningful for `admin` role.
 */
export function resolveIsSuperUser(authUser, users) {
  if (!authUser?.email) return false
  if (authUser.isSuperUser != null) return Boolean(authUser.isSuperUser)
  const u = users?.find((x) => x.email?.toLowerCase() === String(authUser.email).toLowerCase())
  return Boolean(u?.isSuperUser)
}

export function useIsSuperUser() {
  const user = useAppStore((s) => s.auth.user)
  const users = useAppStore((s) => s.users)

  return useMemo(() => resolveIsSuperUser(user, users), [user, users])
}
