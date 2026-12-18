import { asArray, finiteNum, str } from '../utils/safe'

export const QUOTE_STATUS_OPTIONS = ['Draft', 'Sent', 'Accepted', 'Rejected', 'Expired'] as const

export type QuoteItem = {
  name: string
  quantity: number
  price: number
  taxPercent: number
  priceOptionLabel?: string
}

export type QuotationDraft = {
  quoteId: string
  clientId: string
  enquiryId: string
  items: QuoteItem[]
  discount: string
  status: string
}

export function emptyQuoteItem(): QuoteItem {
  return { name: '', quantity: 1, price: 0, taxPercent: 0 }
}

export function emptyQuotationDraft(): QuotationDraft {
  return {
    quoteId: '',
    clientId: '',
    enquiryId: '',
    items: [emptyQuoteItem()],
    discount: '0',
    status: 'Draft',
  }
}

export function calcLineTax(line: QuoteItem) {
  const lineTotal = (Number(line.quantity) || 0) * (Number(line.price) || 0)
  return lineTotal * ((Number(line.taxPercent) || 0) / 100)
}

export function calcQuoteTotals(items: QuoteItem[], discount: number) {
  const list = asArray<QuoteItem>(items)
  const subtotal = list.reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.price) || 0), 0)
  const taxTotal = list.reduce((s, i) => s + calcLineTax(i), 0)
  const total = subtotal + taxTotal
  const finalAmount = Math.max(0, total - (Number(discount) || 0))
  return { subtotal, taxTotal, total, finalAmount }
}

export function mapQuotationToDraft(q: Record<string, any>): QuotationDraft {
  const items = asArray<Record<string, any>>(q.items || q.lineItems)
  return {
    quoteId: str(q.quoteId),
    clientId: str(q.clientId),
    enquiryId: str(q.enquiryId),
    items: items.length
      ? items.map((it) => ({
          name: str(it.name || it.description || it.label),
          quantity: finiteNum(it.quantity) || 1,
          price: finiteNum(it.price ?? it.amount ?? it.unitPrice),
          taxPercent: finiteNum(it.taxPercent),
          priceOptionLabel: str(it.priceOptionLabel) || undefined,
        }))
      : [emptyQuoteItem()],
    discount: String(q.discount ?? 0),
    status: str(q.status, 'Draft'),
  }
}

export function buildQuotationPayload(form: QuotationDraft) {
  const items = form.items
    .filter((it) => it.name.trim())
    .map((it) => ({
      name: it.name.trim(),
      quantity: Number(it.quantity) || 0,
      price: Number(it.price) || 0,
      taxPercent: Number(it.taxPercent) || 0,
      priceOptionLabel: it.priceOptionLabel ? String(it.priceOptionLabel).trim() : '',
    }))
  const discount = Number(form.discount) || 0
  const { subtotal, taxTotal, total, finalAmount } = calcQuoteTotals(items, discount)
  return {
    clientId: form.clientId.trim(),
    enquiryId: form.enquiryId.trim() || undefined,
    quoteId: form.quoteId.trim() || undefined,
    items,
    discount,
    status: form.status || 'Draft',
    subtotal,
    taxTotal,
    total,
    finalAmount,
  }
}

export type PriceOption = {
  key: string
  userId: string
  label: string
  amount: number
  currency: string
}

export type EnquiryPriceRow = {
  lineItemId: string
  description: string
  quantity: number
  options: PriceOption[]
}

export function collectEnquiryPriceRows(enquiry: Record<string, any>): EnquiryPriceRow[] {
  const byUser = (enquiry?.pricingByUser || {}) as Record<string, Record<string, unknown>>
  return asArray<Record<string, any>>(enquiry?.lineItems).map((li) => {
    const lineId = str(li.id)
    const options: PriceOption[] = []
    for (const [userId, byLine] of Object.entries(byUser)) {
      const rows = asArray<Record<string, any>>((byLine as Record<string, unknown>)?.[lineId])
      for (const r of rows) {
        options.push({
          key: `${userId}:${str(r.id || r.label)}`,
          userId,
          label: str(r.label, 'Option'),
          amount: finiteNum(r.amount),
          currency: str(r.currency, 'USD'),
        })
      }
    }
    return {
      lineItemId: lineId,
      description: str(li.description, 'Line item'),
      quantity: finiteNum(li.quantity) || 1,
      options,
    }
  })
}

export function defaultPriceSelections(rows: EnquiryPriceRow[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const row of rows) {
    if (!row.options.length) continue
    const cheapest = [...row.options].sort((a, b) => a.amount - b.amount)[0]
    out[row.lineItemId] = cheapest.key
  }
  return out
}

export function itemsFromEnquirySelections(
  rows: EnquiryPriceRow[],
  selections: Record<string, string>,
): QuoteItem[] {
  const items = rows.map((row) => {
    const opt = row.options.find((o) => o.key === selections[row.lineItemId]) || row.options[0]
    return {
      name: row.description,
      quantity: row.quantity,
      price: opt?.amount || 0,
      taxPercent: 0,
      priceOptionLabel: opt?.label,
    }
  })
  return items.length ? items : [emptyQuoteItem()]
}

export function quotationDisplayId(row: Record<string, any> | null | undefined) {
  if (!row) return '—'
  return str(row.quoteId || row.id, '—')
}
