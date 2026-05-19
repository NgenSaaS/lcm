import { describe, expect, it } from 'vitest'
import { quotationToApiWrite } from './quotationApiWrite'

describe('quotationToApiWrite', () => {
  it('drops read-only timestamps and extra item fields', () => {
    const out = quotationToApiWrite({
      id: 'q1',
      clientId: 'c1',
      quoteId: 'Q-1',
      status: 'Draft',
      createdAt: '2026-05-19T16:54:46.504Z',
      updatedAt: '2026-05-19T16:54:46.504Z',
      items: [{ id: 'i1', name: 'Freight', quantity: 2, price: 100, taxPercent: 10, lineTotal: 220 }],
    })

    expect(out.createdAt).toBeUndefined()
    expect(out.updatedAt).toBeUndefined()
    expect(out.items[0]).toEqual({
      id: 'i1',
      name: 'Freight',
      quantity: 2,
      price: 100,
      taxPercent: 10,
    })
  })
})
