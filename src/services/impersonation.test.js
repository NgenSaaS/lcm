import { afterEach, describe, expect, it } from 'vitest'
import {
  clearImpersonation,
  getImpersonation,
  impersonationToken,
  isImpersonationTab,
  setImpersonation,
} from './impersonation'
import { canImpersonateRow } from '../components/impersonation/ImpersonateAction'

describe('impersonation tab state', () => {
  afterEach(() => clearImpersonation())

  it('keeps the token in this tab only (sessionStorage)', () => {
    expect(isImpersonationTab()).toBe(false)
    setImpersonation({ token: 'tok', expiresAt: '2099-01-01T00:00:00Z' })
    expect(impersonationToken()).toBe('tok')
    expect(isImpersonationTab()).toBe(true)
    expect(localStorage.getItem('lcm_impersonation')).toBeNull()
    clearImpersonation()
    expect(getImpersonation()).toBeNull()
  })

  it('ignores a malformed value', () => {
    sessionStorage.setItem('lcm_impersonation', '{"token":""}')
    expect(getImpersonation()).toBeNull()
  })
})

describe('who can be impersonated from the Users list', () => {
  const sup = { id: 'a', role: 'admin', isSuperUser: true }
  it('a super admin can pick anyone else on the staff', () => {
    expect(canImpersonateRow({ id: 'b', role: 'sales' }, sup)).toBe(true)
    expect(canImpersonateRow({ id: 'c', role: 'admin' }, sup)).toBe(true)
  })
  it('not themselves, portal users, or from a non-super / impersonated session', () => {
    expect(canImpersonateRow({ id: 'a', role: 'admin' }, sup)).toBe(false)
    expect(canImpersonateRow({ id: 'p', role: 'client_portal' }, sup)).toBe(false)
    expect(canImpersonateRow({ id: 'b', role: 'sales' }, { ...sup, isSuperUser: false })).toBe(false)
    expect(canImpersonateRow({ id: 'b', role: 'sales' }, { ...sup, impersonation: { actorId: 'x' } })).toBe(false)
  })
})
