import { describe, it, expect, vi, afterEach } from 'vitest'
import { MARKETING_BRAND_NAME } from '../config/marketingContact'
import { marketingBrandName } from './marketingBrand'

function stubHost(hostname) {
  vi.stubEnv('VITE_ROOT_DOMAIN', 'ngensaas.shop')
  vi.stubGlobal('window', {
    ...window,
    location: { ...window.location, hostname },
  })
}

describe('marketingBrandName', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('returns NgenSaaS on apex marketing host', () => {
    stubHost('ngensaas.shop')
    expect(marketingBrandName('Anything')).toBe(MARKETING_BRAND_NAME)
  })

  it('returns tenant branding on tenant host', () => {
    stubHost('alpha.ngensaas.shop')
    expect(marketingBrandName('Acme Freight')).toBe('Acme Freight')
    expect(marketingBrandName('')).toBe('Logistics CRM')
  })
})
