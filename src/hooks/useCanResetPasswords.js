import { useMemo } from 'react'
import { useAppStore } from '../store/useAppStore'
import { resolveIsSuperUser } from './useIsSuperUser'

/** Must match backend ``FIRST_SUPER_ADMIN_USER_ID`` (default seeded ``u_admin``). */
export const FIRST_SUPER_ADMIN_USER_ID =
  import.meta.env.VITE_FIRST_SUPER_ADMIN_USER_ID || 'u_admin'

export function canResetAnyPassword(authUser, users) {
  if (!authUser?.id) return false
  const isSuper = resolveIsSuperUser(authUser, users)
  return authUser.role === 'admin' && isSuper && authUser.id === FIRST_SUPER_ADMIN_USER_ID
}

export function useCanResetPasswords() {
  const user = useAppStore((s) => s.auth.user)
  const users = useAppStore((s) => s.users)
  return useMemo(() => canResetAnyPassword(user, users), [user, users])
}
