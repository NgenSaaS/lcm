/** @typedef {{ name: string, quantity: number, price: number, taxPercent: number, priceOptionLabel?: string }} DocLineItem */

/** @typedef {{ key: string, id?: string, label: string, amount: number, currency: string }} PriceOption */

/** @typedef {{ lineItemId: string, description: string, quantity: number, options: PriceOption[], defaultSelectedKey: string }} EnquiryPriceSelectionRow */

/**
 * @param {{ companyName?: string, clientName?: string, email?: string, contactPerson?: string }} client
 */
export function clientDisplayLabel(client) {
  if (!client) return ''
  const name = String(client.companyName || client.clientName || '').trim()
  const bits = [name, client.contactPerson, client.email].filter(Boolean)
  return bits.join(' · ') || client.id || ''
}

/**
 * @param {{ companyName?: string, clientName?: string, email?: string, contactPerson?: string }} client
 */
export function clientSearchText(client) {
  if (!client) return ''
  return [client.companyName, client.clientName, client.contactPerson, client.email, client.phone, client.city, client.country]
    .filter(Boolean)
    .join(' ')
}

/**
 * @param {{ enquiryId?: string, commodityDescription?: string, description?: string, status?: string }} enquiry
 */
export function enquiryDisplayLabel(enquiry) {
  if (!enquiry) return ''
  const ref = enquiry.enquiryId || enquiry.id || ''
  const desc = String(enquiry.commodityDescription || enquiry.description || '').trim()
  const status = enquiry.status ? ` [${enquiry.status}]` : ''
  return desc ? `${ref} — ${desc}${status}` : ref
}

/**
 * @param {{ quoteId?: string, status?: string, finalAmount?: number }} quotation
 */
export function quotationDisplayLabel(quotation) {
  if (!quotation) return ''
  const ref = quotation.quoteId || quotation.id || ''
  const amt = Number(quotation.finalAmount)
  const amtStr = Number.isFinite(amt) ? ` — $${amt.toFixed(2)}` : ''
  const status = quotation.status ? ` [${quotation.status}]` : ''
  return `${ref}${amtStr}${status}`
}

/**
 * Collect pricing rows for an enquiry line across all assigned pricing users.
 * @param {Record<string, Record<string, { id?: string, label?: string, amount?: number, currency?: string }[]>>} pricingByUser
 * @param {string} lineItemId
 */
export function collectPricesForEnquiryLine(pricingByUser, lineItemId) {
  const out = []
  if (!pricingByUser || !lineItemId) return out
  for (const byLine of Object.values(pricingByUser)) {
    const rows = byLine?.[lineItemId]
    if (Array.isArray(rows)) out.push(...rows)
  }
  return out
}

/**
 * @param {{ id?: string, label?: string, amount?: number, currency?: string }[]} prices
 * @returns {PriceOption[]}
 */
export function normalizePriceOptions(prices) {
  return (prices || []).map((p, i) => ({
    key: p.id ? `id:${p.id}` : `i:${i}:${String(p.label || '')}:${Number(p.amount) || 0}`,
    id: p.id,
    label: String(p.label || '').trim() || `Option ${String.fromCharCode(65 + Math.min(i, 25))}`,
    amount: Number(p.amount) || 0,
    currency: p.currency ? String(p.currency) : 'USD',
  }))
}

/**
 * @param {PriceOption[]} options
 */
export function pickMinimumPriceOptionKey(options) {
  if (!options?.length) return ''
  let best = options[0]
  for (const o of options) {
    if (o.amount < best.amount) best = o
  }
  return best.key
}

/**
 * Short price-option label for UI (e.g. "Option A"), not the full default "Option A — line desc".
 * @param {string} [optionLabel]
 * @param {string} [lineDescription]
 */
export function priceOptionDisplayLabel(optionLabel, lineDescription) {
  const label = String(optionLabel || '').trim()
  const desc = String(lineDescription || '').trim()
  if (!label) return ''
  if (desc && label === desc) return ''

  if (desc && label.endsWith(` — ${desc}`)) {
    return label.slice(0, label.length - desc.length - 3).trim()
  }
  if (desc && label.startsWith(`${desc} — `)) {
    return label.slice(desc.length + 3).trim()
  }

  const optionPrefix = label.match(/^(Option [A-Z0-9]+)(?:\s+—\s+.*)?$/i)
  if (optionPrefix) return optionPrefix[1]

  return label
}

/**
 * @param {{ lineItems?: { id?: string, description?: string, quantity?: number }[], pricingByUser?: Record<string, Record<string, { id?: string, label?: string, amount?: number, currency?: string }[]>> }} enquiry
 * @returns {EnquiryPriceSelectionRow[]}
 */
export function buildEnquiryPriceSelectionRows(enquiry) {
  const lines = enquiry?.lineItems || []
  return lines.map((li, lineIdx) => {
    const prices = collectPricesForEnquiryLine(enquiry.pricingByUser, li.id)
    const options = normalizePriceOptions(prices)
    const defaultSelectedKey = pickMinimumPriceOptionKey(options) || options[0]?.key || ''
    return {
      lineItemId: li.id || `line-${lineIdx}`,
      description: String(li.description || '').trim() || 'Line item',
      quantity: Math.max(1, Number(li.quantity) || 1),
      options,
      defaultSelectedKey,
    }
  })
}

/**
 * True when any enquiry line has more than one pricing option (confirmation required).
 * @param {{ lineItems?: unknown[], pricingByUser?: Record<string, Record<string, unknown[]>> }} enquiry
 */
export function enquiryNeedsPriceSelection(enquiry) {
  return buildEnquiryPriceSelectionRows(enquiry).some((row) => row.options.length > 1)
}

/**
 * Default selection map: minimum price per line (or sole option / empty).
 * @param {{ lineItems?: { id?: string }[], pricingByUser?: Record<string, Record<string, unknown[]>> }} enquiry
 * @returns {Record<string, string>}
 */
export function defaultEnquiryPriceSelections(enquiry) {
  /** @type {Record<string, string>} */
  const out = {}
  for (const row of buildEnquiryPriceSelectionRows(enquiry)) {
    out[row.lineItemId] = row.defaultSelectedKey
  }
  return out
}

/**
 * One document line per enquiry line using chosen price options.
 * @param {{ lineItems?: { id?: string, description?: string, quantity?: number }[], pricingByUser?: Record<string, Record<string, { id?: string, label?: string, amount?: number, currency?: string }[]>> }} enquiry
 * @param {Record<string, string>} [selectionsByLineId] — lineItemId → option key
 * @returns {DocLineItem[]}
 */
export function documentLineItemsFromEnquirySelections(enquiry, selectionsByLineId = {}) {
  const rows = buildEnquiryPriceSelectionRows(enquiry)
  /** @type {DocLineItem[]} */
  const items = []

  for (const row of rows) {
    if (!row.options.length) {
      items.push({
        name: row.description,
        quantity: row.quantity,
        price: 0,
        taxPercent: 0,
      })
      continue
    }

    const selectedKey = selectionsByLineId[row.lineItemId] || row.defaultSelectedKey
    const opt = row.options.find((o) => o.key === selectedKey) || row.options[0]
    const priceOptionLabel = priceOptionDisplayLabel(opt.label, row.description)
    items.push({
      name: row.description,
      priceOptionLabel: priceOptionLabel || undefined,
      quantity: row.quantity,
      price: opt.amount,
      taxPercent: 0,
    })
  }

  return items.length ? items : [{ name: '', quantity: 1, price: 0, taxPercent: 0 }]
}

/**
 * Apply minimum (or only) price per enquiry line — used when no confirmation modal is needed.
 * @param {{ lineItems?: { id?: string, description?: string, quantity?: number }[], pricingByUser?: Record<string, Record<string, { id?: string, label?: string, amount?: number, currency?: string }[]>> }} enquiry
 * @returns {DocLineItem[]}
 */
export function enquiryToDocumentLineItems(enquiry) {
  return documentLineItemsFromEnquirySelections(enquiry, defaultEnquiryPriceSelections(enquiry))
}

/**
 * Copy quotation line items (selected prices from quote) into invoice form rows.
 * @param {{ items?: DocLineItem[] }} quotation
 * @returns {DocLineItem[]}
 */
/**
 * Split legacy stored names ("Line — Option A — Line") into name + priceOptionLabel when editing.
 * @param {Record<string, unknown>} item
 */
export function parseStoredDocumentLineItem(item) {
  const row = { ...item }
  if (row.priceOptionLabel) {
    row.name = String(row.name || '').trim()
    return row
  }

  const name = String(row.name || '').trim()
  const parts = name.split(' — ').map((p) => p.trim()).filter(Boolean)
  if (parts.length >= 3 && parts[0] === parts[parts.length - 1]) {
    return {
      ...row,
      name: parts[0],
      priceOptionLabel: priceOptionDisplayLabel(parts[1], parts[0]),
    }
  }
  if (parts.length >= 2) {
    const tail = parts[parts.length - 1]
    const head = parts.slice(0, -1).join(' — ')
    if (/^Option [A-Z0-9]+$/i.test(tail)) {
      return { ...row, name: head, priceOptionLabel: tail }
    }
    if (/^Option [A-Z0-9]+$/i.test(parts[1])) {
      return {
        ...row,
        name: parts[0],
        priceOptionLabel: priceOptionDisplayLabel(parts[1], parts[0]),
      }
    }
  }

  return row
}

export function quotationToDocumentLineItems(quotation) {
  const src = quotation?.items || []
  if (!src.length) return [{ name: '', quantity: 1, price: 0, taxPercent: 0 }]
  return src.map((it) => {
    const parsed = parseStoredDocumentLineItem(it)
    return {
      name: String(parsed.name || '').trim(),
      quantity: Number(parsed.quantity) || 0,
      price: Number(parsed.price) || 0,
      taxPercent: Number(parsed.taxPercent) || 0,
      ...(parsed.priceOptionLabel ? { priceOptionLabel: parsed.priceOptionLabel } : {}),
    }
  })
}
