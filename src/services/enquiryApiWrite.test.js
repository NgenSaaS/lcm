import { describe, expect, it } from 'vitest'
import { enquiryToApiWrite } from './enquiryApiWrite'

describe('enquiryToApiWrite', () => {
  it('maps read aliases to write fields and drops forbidden keys', () => {
    const out = enquiryToApiWrite({
      clientId: 'c1',
      commodityDescription: 'Widgets',
      description: 'ignored alias',
      notes: 'Demo seed — customs broker',
      internalNotes: undefined,
      expectedValue: 18500,
      targetBudget: undefined,
      createdAt: '2026-05-19T06:35:10Z',
      updatedAt: '2026-05-19T06:35:10Z',
      lineItems: [{ id: 'li1', description: 'Freight', quantity: 2, extra: true }],
      pricingByUser: {
        u1: {
          li1: [{ id: 'p1', label: 'Sea', amount: 100, currency: 'USD', foo: 'bar' }],
        },
      },
    })

    expect(out.notes).toBeUndefined()
    expect(out.description).toBeUndefined()
    expect(out.expectedValue).toBeUndefined()
    expect(out.createdAt).toBeUndefined()
    expect(out.updatedAt).toBeUndefined()
    expect(out.internalNotes).toBe('Demo seed — customs broker')
    expect(out.targetBudget).toBe(18500)
    expect(out.lineItems[0]).toEqual({
      id: 'li1',
      description: 'Freight',
      quantity: 2,
      assignedPricingUserIds: [],
    })
    expect(out.pricingByUser.u1.li1[0]).toEqual({
      id: 'p1',
      label: 'Sea',
      amount: 100,
      currency: 'USD',
    })
  })
})
