/**
 * Map a store/bootstrap quotation to strict POST/PUT body (`QuotationWrite`).
 * Drops read-only fields (createdAt, updatedAt, etc.) the API rejects.
 */

const QUOTATION_WRITE_KEYS = new Set([
  'id',
  'quoteId',
  'clientId',
  'enquiryId',
  'status',
  'currency',
  'discount',
  'subtotal',
  'taxTotal',
  'total',
  'finalAmount',
  'clientResponseToken',
  'clientRespondedAt',
  'clientResponseAction',
  'items',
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
 * @param {Record<string, unknown>} quotation
 * @returns {Record<string, unknown>}
 */
export function quotationToApiWrite(quotation) {
  const src = { ...quotation }
  const out = {}

  for (const key of QUOTATION_WRITE_KEYS) {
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
