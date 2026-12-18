import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  COOKIE_CONSENT_KEY,
  getCookieConsent,
  setCookieConsent,
} from './marketingAnalytics'

describe('marketingAnalytics consent', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.stubGlobal('window', {
      ...window,
      location: { hostname: 'localhost' },
    })
  })

  it('returns null when unset', () => {
    expect(getCookieConsent()).toBe(null)
  })

  it('stores accepted and rejected', () => {
    setCookieConsent('accepted')
    expect(localStorage.getItem(COOKIE_CONSENT_KEY)).toBe('accepted')
    expect(getCookieConsent()).toBe('accepted')
    setCookieConsent('rejected')
    expect(getCookieConsent()).toBe('rejected')
  })
})
