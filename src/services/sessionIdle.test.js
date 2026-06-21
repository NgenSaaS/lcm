import { describe, expect, it } from 'vitest'
import {
  getSessionIdleConfig,
  isIdleExpired,
  secondsUntilIdleLogout,
  shouldShowIdleWarning,
} from './sessionIdle'

describe('sessionIdle', () => {
  it('defaults to 30 minute idle with 2 minute warning', () => {
    const cfg = getSessionIdleConfig()
    expect(cfg.idleMinutes).toBe(30)
    expect(cfg.warnMinutes).toBe(2)
    expect(cfg.idleMs).toBe(30 * 60_000)
  })

  it('detects expiry and warning window', () => {
    const cfg = { idleMs: 30 * 60_000, warnMs: 2 * 60_000, idleMinutes: 30, warnMinutes: 2 }
    const now = 1_700_000_000_000
    const last = now - 29 * 60_000
    expect(isIdleExpired(last, now, cfg)).toBe(false)
    expect(shouldShowIdleWarning(last, now, cfg)).toBe(true)
    expect(secondsUntilIdleLogout(last, now, cfg)).toBe(60)

    const expiredAt = now - 31 * 60_000
    expect(isIdleExpired(expiredAt, now, cfg)).toBe(true)
    expect(secondsUntilIdleLogout(expiredAt, now, cfg)).toBe(0)
  })
})
