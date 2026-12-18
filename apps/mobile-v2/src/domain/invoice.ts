import { asArray, finiteNum, str } from '../utils/safe'
import { QuoteItem, calcLineTax } from './quotation'

export const PAYMENT_STATUS_OPTIONS = ['Pending', 'Paid', 'Overdue'] as const

export type InvoiceDraft = {
  invoiceId: string
  clientId: string
  quoteId: string
  billingAddress: string
  items: QuoteItem[]
  paidAmount: string
  paymentStatus: string
  paymentMethod: string
  dueDate: string
}

export function emptyInvoiceDraft(): InvoiceDraft {
  return {
    invoiceId: '',
    clientId: '',
    quoteId: '',
    billingAddress: '',
    items: [{ name: '', quantity: 1, price: 0, taxPercent: 0 }],
    paidAmount: '0',
    paymentStatus: 'Pending',
    paymentMethod: 'Bank transfer',
    dueDate: '',
  }
}

export function calcInvoiceTotals(items: QuoteItem[]) {
  const list = asArray<QuoteItem>(items)
  const subtotal = list.reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.price) || 0), 0)
  const taxTotal = list.reduce((s, i) => s + calcLineTax(i), 0)
  return subtotal + taxTotal
}

export function derivePaymentStatus(total: number, paidVal: number, explicit: string, due: string) {
  if (explicit === 'Paid') return 'Paid'
  if (paidVal >= total && total > 0) return 'Paid'
  if (due && explicit !== 'Paid') {
    const d = Date.parse(due)
    if (Number.isFinite(d) && Date.now() > d) return 'Overdue'
  }
  return explicit === 'Overdue' ? 'Overdue' : 'Pending'
}

export function mapInvoiceToDraft(inv: Record<string, any>): InvoiceDraft {
  const items = asArray<Record<string, any>>(inv.items || inv.lineItems)
  return {
    invoiceId: str(inv.invoiceId),
    clientId: str(inv.clientId),
    quoteId: str(inv.quoteId),
    billingAddress: str(inv.billingAddress),
    items: items.length
      ? items.map((it) => ({
          name: str(it.name || it.description || it.label),
          quantity: finiteNum(it.quantity) || 1,
          price: finiteNum(it.price ?? it.amount ?? it.unitPrice),
          taxPercent: finiteNum(it.taxPercent),
        }))
      : [{ name: '', quantity: 1, price: 0, taxPercent: 0 }],
    paidAmount: String(inv.paidAmount ?? 0),
    paymentStatus: str(inv.paymentStatus, 'Pending'),
    paymentMethod: str(inv.paymentMethod, 'Bank transfer'),
    dueDate: str(inv.dueDate).slice(0, 10),
  }
}

export function draftFromQuote(quote: Record<string, any>): InvoiceDraft {
  const q = mapInvoiceToDraft({
    ...quote,
    quoteId: quote.id || quote.quoteId,
    items: quote.items || quote.lineItems,
  })
  return {
    ...emptyInvoiceDraft(),
    clientId: q.clientId || str(quote.clientId),
    quoteId: str(quote.id || quote.quoteId),
    items: q.items,
  }
}

export function buildInvoicePayload(form: InvoiceDraft) {
  const items = form.items
    .filter((it) => it.name.trim())
    .map((it) => ({
      name: it.name.trim(),
      quantity: Number(it.quantity) || 0,
      price: Number(it.price) || 0,
      taxPercent: Number(it.taxPercent) || 0,
    }))
  const total = calcInvoiceTotals(items)
  const paidVal = Number(form.paidAmount) || 0
  const dueAmount = Math.max(0, total - paidVal)
  const paymentStatus = derivePaymentStatus(total, paidVal, form.paymentStatus, form.dueDate)
  return {
    invoiceId: form.invoiceId.trim() || undefined,
    clientId: form.clientId.trim(),
    quoteId: form.quoteId.trim() || undefined,
    billingAddress: form.billingAddress.trim(),
    items,
    paidAmount: paidVal,
    totalAmount: total,
    dueAmount,
    paymentStatus,
    paymentMethod: form.paymentMethod.trim() || 'Bank transfer',
    dueDate: form.dueDate.trim() || undefined,
  }
}

export function invoiceDisplayId(row: Record<string, any> | null | undefined) {
  if (!row) return '—'
  return str(row.invoiceId || row.id, '—')
}
