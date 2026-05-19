/**
 * Map a store/bootstrap invoice to strict POST/PUT body (`InvoiceWrite`).
 * Drops read-only fields (createdAt, updatedAt, etc.) the API rejects.
 */

const INVOICE_WRITE_KEYS = new Set([
  'id',
  'invoiceId',
  'clientId',
  'quoteId',
  'billingAddress',
  'items',
  'totalAmount',
  'paidAmount',
  'dueAmount',
  'paymentStatus',
  'paymentMethod',
  'currency',
  'dueDate',
])

function cleanItem(it) {
  return {
    id: it.id,
    name: String(it.name || '').trim() || 'Line',
    quantity: Number(it.quantity) || 1,
    price: Number(it.price) || 0,
    taxPercent: Number(it.taxPercent) || 0,
  }
}

/**
 * @param {Record<string, unknown>} invoice
 * @returns {Record<string, unknown>}
 */
export function invoiceToApiWrite(invoice) {
  const src = { ...invoice }
  const out = {}

  for (const key of INVOICE_WRITE_KEYS) {
    if (key === 'items') {
      out.items = (src.items || []).map(cleanItem)
      continue
    }
    if (Object.prototype.hasOwnProperty.call(src, key) && src[key] !== undefined) {
      out[key] = src[key]
    }
  }

  return out
}
