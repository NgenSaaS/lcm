import { describe, expect, it } from 'vitest'
import { isWorkspacelessPlatformAdmin } from './authSession'

describe('isWorkspacelessPlatformAdmin', () => {
  it('is true only for a platform admin with no workspace', () => {
    expect(isWorkspacelessPlatformAdmin({ isPlatformAdmin: true, tenantId: null })).toBe(true)
    expect(isWorkspacelessPlatformAdmin({ isPlatformAdmin: true, tenantId: '' })).toBe(true)
    expect(isWorkspacelessPlatformAdmin({ isPlatformAdmin: true, tenantId: 't_1' })).toBe(false)
    expect(isWorkspacelessPlatformAdmin({ isPlatformAdmin: false, tenantId: null })).toBe(false)
    expect(isWorkspacelessPlatformAdmin(null)).toBe(false)
  })
})
