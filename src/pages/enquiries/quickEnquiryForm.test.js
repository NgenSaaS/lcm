import { describe, it, expect } from 'vitest'
import { buildQuickFormPayload, emptyQuickForm, validateQuickForm } from './quickEnquiryForm'
import { validateEnquiry } from './enquiryShared'

const filled = {
  ...emptyQuickForm(),
  clientId: 'c1',
  originCity: 'Chennai',
  destCity: 'Rotterdam',
  serviceType: 'sea',
  shipmentType: 'export',
  commodity: '12 pallets of auto parts',
  readyDate: '2026-12-01',
}

describe('quick enquiry form', () => {
  it('flags every missing essential', () => {
    const e = validateQuickForm(emptyQuickForm())
    expect(Object.keys(e).sort()).toEqual(
      ['clientId', 'commodity', 'destination', 'origin', 'serviceType', 'shipmentType'].sort(),
    )
  })

  it('accepts a filled form; ready date stays optional', () => {
    expect(validateQuickForm({ ...filled, readyDate: '' })).toEqual({})
  })

  it('builds a payload that passes the full-form rules', () => {
    const p = buildQuickFormPayload(filled, [{ id: 'c1', companyName: 'Acme', email: 'a@acme.test' }])
    expect(p.clientId).toBe('c1')
    expect(p.serviceType).toBe('sea')
    expect(p.shipmentType).toBe('export')
    expect(p.enquiryTemplate).toBe('sea_export')
    expect(p.originCity).toBe('Chennai')
    expect(p.destCity).toBe('Rotterdam')
    expect(p.customerCompanyName).toBe('Acme')
    expect(p.source).toBe('quick_bot')
    expect(p.status).toBe('New')
    expect(p.lineItems).toHaveLength(1)
    expect(p.lineItems[0].description).toContain('auto parts')
    expect(validateEnquiry({ ...p, cargoLines: p.cargoLines || [] })).toEqual({})
  })
})
