import { describe, expect, it } from 'vitest'
import {
  buildEnquiryPriceSelectionRows,
  documentLineItemsFromEnquirySelections,
  enquiryNeedsPriceSelection,
  enquiryToDocumentLineItems,
  pickMinimumPriceOptionKey,
  priceOptionDisplayLabel,
  parseStoredDocumentLineItem,
  quotationToDocumentLineItems,
} from './documentLineItems'

const sampleEnquiry = {
  lineItems: [
    { id: 'li1', description: 'Ocean FCL', quantity: 2 },
    { id: 'li2', description: 'Trucking', quantity: 1 },
  ],
  pricingByUser: {
    u1: {
      li1: [
        { id: 'p1', label: 'Option A', amount: 1200 },
        { id: 'p2', label: 'Option B', amount: 980 },
      ],
    },
  },
}

describe('documentLineItems', () => {
  it('detects when price confirmation is required', () => {
    expect(enquiryNeedsPriceSelection(sampleEnquiry)).toBe(true)
    expect(
      enquiryNeedsPriceSelection({
        lineItems: [{ id: 'li1', description: 'Only', quantity: 1 }],
        pricingByUser: { u1: { li1: [{ label: 'Solo', amount: 100 }] } },
      }),
    ).toBe(false)
  })

  it('picks minimum price per line by default', () => {
    const items = enquiryToDocumentLineItems(sampleEnquiry, { u1: 'Alice' })
    expect(items).toHaveLength(2)
    expect(items[0].name).toBe('Ocean FCL')
    expect(items[0].priceOptionLabel).toBe('Option B quoted by Alice')
    expect(items[0].price).toBe(980)
    expect(items[0].quantity).toBe(2)
    expect(items[1].name).toBe('Trucking')
    expect(items[1].price).toBe(0)
    expect(items[1].priceOptionLabel).toBeUndefined()
  })

  it('applies explicit per-line selections', () => {
    const options = sampleEnquiry.pricingByUser.u1.li1
    const keyA = `id:${options[0].id}`
    const items = documentLineItemsFromEnquirySelections(sampleEnquiry, { li1: keyA }, { u1: 'Alice' })
    expect(items[0].name).toBe('Ocean FCL')
    expect(items[0].priceOptionLabel).toBe('Option A quoted by Alice')
    expect(items[0].price).toBe(1200)
  })

  it('sets quoted-by subtitle on confirm selection', () => {
    const enq = {
      lineItems: [{ id: 'li1', description: 'Ocean FCL', quantity: 1 }],
      pricingByUser: {
        u1: { li1: [{ id: 'p1', label: 'Option A — Ocean FCL', amount: 1200 }] },
        u2: { li1: [{ id: 'p2', label: 'Option A — Ocean FCL', amount: 900 }] },
      },
    }
    const items = documentLineItemsFromEnquirySelections(enq, { li1: 'id:p2' }, { u1: 'Alice', u2: 'Bob' })
    expect(items[0].name).toBe('Ocean FCL')
    expect(items[0].price).toBe(900)
    expect(items[0].priceOptionLabel).toBe('Option A quoted by Bob')
  })

  it('consolidates multiple pricing users with unique sequences per user', () => {
    const enq = {
      lineItems: [{ id: 'li1', description: 'Ocean FCL', quantity: 1 }],
      pricingByUser: {
        u1: { li1: [{ id: 'p1', label: 'Option A — Ocean FCL', amount: 1200 }] },
        u2: { li1: [{ id: 'p2', label: 'Option A — Ocean FCL', amount: 900 }] },
      },
    }
    const rows = buildEnquiryPriceSelectionRows(enq, { u1: 'Alice', u2: 'Bob' })
    expect(rows[0].totalQuoteCount).toBe(2)
    expect(rows[0].topThreeOptions).toHaveLength(2)
    expect(rows[0].topThreeOptions[0].quotedByName).toBe('Bob')
    expect(rows[0].topThreeOptions[0].optionCode).toBe('Option A')
    const items = enquiryToDocumentLineItems(enq, { u1: 'Alice', u2: 'Bob' })
    expect(items[0].priceOptionLabel).toBe('Option A quoted by Bob')
    expect(items[0].price).toBe(900)
  })

  it('strips line description from default pricing labels', () => {
    expect(priceOptionDisplayLabel('Option A — Ocean FCL SHA→RTM', 'Ocean FCL SHA→RTM')).toBe('Option A')
    expect(priceOptionDisplayLabel('Ocean FCL SHA→RTM — Option A', 'Ocean FCL SHA→RTM')).toBe('Option A')
    expect(priceOptionDisplayLabel('Option A', 'Ocean FCL')).toBe('Option A')
  })

  it('uses full enquiry-style default labels on lines with description suffix', () => {
    const enq = {
      lineItems: [{ id: 'li1', description: 'Ocean FCL SHA→RTM', quantity: 1 }],
      pricingByUser: {
        u1: {
          li1: [{ id: 'p1', label: 'Option A — Ocean FCL SHA→RTM', amount: 500 }],
        },
      },
    }
    const items = enquiryToDocumentLineItems(enq, { u1: 'Pricer' })
    expect(items[0].name).toBe('Ocean FCL SHA→RTM')
    expect(items[0].priceOptionLabel).toBe('Option A quoted by Pricer')
  })

  it('pickMinimumPriceOptionKey chooses lowest amount', () => {
    const key = pickMinimumPriceOptionKey([
      { key: 'a', label: 'A', amount: 50, currency: 'USD' },
      { key: 'b', label: 'B', amount: 40, currency: 'USD' },
    ])
    expect(key).toBe('b')
  })

  it('parses legacy combined line names when loading', () => {
    const parsed = parseStoredDocumentLineItem({
      name: 'Ocean FCL SHA→RTM — Option A — Ocean FCL SHA→RTM',
      quantity: 1,
      price: 899,
    })
    expect(parsed.name).toBe('Ocean FCL SHA→RTM')
    expect(parsed.priceOptionLabel).toBe('Option A')
  })

  it('copies quotation items for invoices and splits legacy names', () => {
    const items = quotationToDocumentLineItems({
      items: [{ name: 'Ocean FCL — Option B', quantity: 2, price: 980, taxPercent: 0 }],
    })
    expect(items[0]).toEqual({
      name: 'Ocean FCL',
      priceOptionLabel: 'Option B',
      quantity: 2,
      price: 980,
      taxPercent: 0,
    })
  })

  it('includes additional service tags as quotation lines when not already a pricing line', () => {
    const enq = {
      lineItems: [{ id: 'li1', description: 'Ocean FCL', quantity: 1 }],
      pricingByUser: {
        u1: { li1: [{ id: 'p1', label: 'Option A', amount: 500 }] },
      },
      additionalServiceTags: ['Cargo Insurance', 'Inland Transport Origin'],
    }
    const items = enquiryToDocumentLineItems(enq, { u1: 'Alice' })
    expect(items).toHaveLength(3)
    expect(items[0].name).toBe('Ocean FCL')
    expect(items[0].price).toBe(500)
    expect(items[1].name).toBe('Cargo Insurance')
    expect(items[1].price).toBe(0)
    expect(items[2].name).toBe('Inland Transport Origin')
    expect(items[2].price).toBe(0)
  })

  it('does not duplicate additional service tags already represented by a pricing line', () => {
    const enq = {
      lineItems: [
        { id: 'li1', description: 'Ocean FCL', quantity: 1 },
        { id: 'li2', description: 'Cargo Insurance', quantity: 1 },
      ],
      pricingByUser: {
        u1: {
          li1: [{ id: 'p1', label: 'Option A', amount: 500 }],
          li2: [{ id: 'p2', label: 'Option A', amount: 120 }],
        },
      },
      additionalServiceTags: ['Cargo Insurance'],
    }
    const items = enquiryToDocumentLineItems(enq, { u1: 'Alice' })
    expect(items).toHaveLength(2)
    expect(items.filter((it) => it.name === 'Cargo Insurance')).toHaveLength(1)
    expect(items[1].price).toBe(120)
  })

  it('applies pricing to additional service lines when quotes exist on a matching line item', () => {
    const enq = {
      lineItems: [
        { id: 'li1', description: 'Ocean FCL', quantity: 1 },
        { id: 'li_ins', description: 'Cargo Insurance', quantity: 1 },
      ],
      pricingByUser: {
        u1: {
          li1: [{ id: 'p1', label: 'Option A', amount: 500 }],
          li_ins: [{ id: 'p2', label: 'Option A', amount: 85 }],
        },
      },
      additionalServiceTags: ['Cargo Insurance'],
      insuranceRequired: 'yes',
    }
    const items = enquiryToDocumentLineItems(enq, { u1: 'Alice' })
    expect(items).toHaveLength(2)
    expect(items[1].name).toBe('Cargo Insurance')
    expect(items[1].price).toBe(85)
  })
})
