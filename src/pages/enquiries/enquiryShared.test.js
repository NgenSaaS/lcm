import { describe, expect, it } from 'vitest'
import {
  formFromExtracted,
  pricingLinesFromForm,
  routeBannerLabel,
  linePrimaryPricingUserId,
  pricingLineSourceLabel,
  syncFormPricingLines,
} from './enquiryShared'

describe('routeBannerLabel', () => {
  it('joins port and city', () => {
    expect(routeBannerLabel('INNSA', 'Mumbai')).toBe('INNSA / Mumbai')
    expect(routeBannerLabel('INNSA', '')).toBe('INNSA')
  })
})

describe('pricingLinesFromForm', () => {
  it('builds cargo and service rows', () => {
    const lines = pricingLinesFromForm(
      [{ id: 'c1', description: 'Electronics', quantity: 10 }],
      ['Cargo Insurance'],
      [],
    )
    expect(lines).toHaveLength(2)
    expect(lines[0].sourceType).toBe('cargo')
    expect(lines[0].description).toBe('Electronics')
    expect(lines[0].quantity).toBe(10)
    expect(lines[1].sourceType).toBe('service')
    expect(lines[1].description).toBe('Cargo Insurance')
  })

  it('preserves pricing assignee when service tag toggles', () => {
    const existing = [
      {
        id: 'li1',
        sourceKey: 'service:Cargo Insurance',
        sourceType: 'service',
        description: 'Cargo Insurance',
        quantity: 1,
        assignedPricingUserIds: ['u_pricing1'],
      },
    ]
    const lines = pricingLinesFromForm([], ['Cargo Insurance'], existing)
    expect(lines[0].assignedPricingUserIds).toEqual(['u_pricing1'])
  })
})

describe('linePrimaryPricingUserId', () => {
  it('returns first assignee', () => {
    expect(linePrimaryPricingUserId({ assignedPricingUserIds: ['a', 'b'] })).toBe('a')
    expect(linePrimaryPricingUserId({ assignedPricingUserIds: [] })).toBe('')
  })
})

describe('pricingLineSourceLabel', () => {
  it('labels cargo and service rows', () => {
    const cargo = [{ id: 'c1', description: 'Widgets' }, { id: 'c2', description: 'Parts' }]
    expect(
      pricingLineSourceLabel({ sourceType: 'cargo', sourceKey: 'cargo:c2' }, cargo),
    ).toBe('From cargo line 2')
    expect(pricingLineSourceLabel({ sourceType: 'service', sourceKey: 'service:Insurance' }, cargo)).toBe(
      'From additional service',
    )
  })
})

describe('syncFormPricingLines', () => {
  it('merges cargo and services into line items on submit shape', () => {
    const out = syncFormPricingLines({
      cargoLines: [{ id: 'c1', description: 'Electronics', quantity: 5 }],
      additionalServiceTags: ['Cargo Insurance'],
      lineItems: [],
    })
    expect(out.lineItems).toHaveLength(2)
    expect(out.lineItems[0].description).toBe('Electronics')
    expect(out.lineItems[1].description).toBe('Cargo Insurance')
  })
})

describe('formFromExtracted', () => {
  it('overlays extract JSON onto empty enquiry defaults', () => {
    const form = formFromExtracted({
      customerCompanyName: 'Acme Freight',
      originCountry: 'IN',
      destCountry: 'United States',
      commodityDescription: 'Widgets',
      hsCode: '8708.99',
      cargoLines: [{ description: 'Widgets', quantity: 4, grossWeightKg: 12 }],
      internalNotes: 'BL: ABC123\nAWB: 999\nCNTR: MSKU1',
      unknownKeyShouldDrop: 'nope',
    })
    expect(form.customerCompanyName).toBe('Acme Freight')
    expect(form.originCountry).toBe('IN')
    expect(form.destCountry).toBe('US')
    expect(form.commodityDescription).toBe('Widgets')
    expect(form.hsCode).toBe('8708.99')
    expect(form.cargoLines[0].description).toBe('Widgets')
    expect(form.cargoLines[0].quantity).toBe('4')
    expect(form.internalNotes).toContain('BL: ABC123')
    expect(form.internalNotes).toContain('AWB: 999')
    expect(form.unknownKeyShouldDrop).toBeUndefined()
    expect(form.clientId).toBe('')
  })
})
