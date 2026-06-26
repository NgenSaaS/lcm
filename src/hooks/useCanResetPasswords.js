import { useMemo } from 'react'
import { useAppStore } from '../store/useAppStore'
import { resolveIsSuperUser } from './useIsSuperUser'
import { canEditSettings } from '../utils/permissions'

export function canResetAnyPassword(authUser, users) {
  if (!authUser?.id) return false
  const isSuper = resolveIsSuperUser(authUser, users)
  return canEditSettings(authUser.role, isSuper)
}

export function useCanResetPasswords() {
  const user = useAppStore((s) => s.auth.user)
  const users = useAppStore((s) => s.users)
  return useMemo(() => canResetAnyPassword(user, users), [user, users])
}
