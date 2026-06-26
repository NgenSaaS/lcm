import { describe, expect, it } from 'vitest'
import {
  buildQuickEnquiryPayload,
  emptyQuickEnquiryState,
  validateQuickStep,
} from './quickEnquiryShared'

describe('quickEnquiryShared', () => {
  const clients = [{ id: 'c1', companyName: 'ACME Ltd', email: 'a@acme.com' }]

  it('validates required client step', () => {
    expect(validateQuickStep('client', emptyQuickEnquiryState())).toBe('Select a client')
    expect(validateQuickStep('client', { ...emptyQuickEnquiryState(), clientId: 'c1' })).toBeNull()
  })

  it('builds enquiry payload with quick_bot source and line item', () => {
    const state = {
      ...emptyQuickEnquiryState(),
      clientId: 'c1',
      shipmentType: 'export',
      serviceType: 'sea',
      seaMode: 'FCL',
      originCity: 'Mumbai',
      originCountry: 'IN',
      destCity: 'Rotterdam',
      destCountry: 'NL',
      commodityDescription: 'Machinery',
      packagingType: 'pallets',
      numPackages: '4',
      seaContainerCount: '2',
      seaContainerType: '40HC',
      readyPreset: 'week',
    }
    const payload = buildQuickEnquiryPayload(state, clients)
    expect(payload.source).toBe('quick_bot')
    expect(payload.clientId).toBe('c1')
    expect(payload.serviceType).toBe('sea')
    expect(payload.shipmentType).toBe('export')
    expect(payload.lineItems?.length).toBeGreaterThan(0)
    expect(payload.lineItems[0].description).toContain('Machinery')
  })
})
