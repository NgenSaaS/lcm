/** @typedef {{ name: string, quantity: number, price: number, taxPercent: number, priceOptionLabel?: string }} DocLineItem */

/** @typedef {{ key: string, id?: string, label: string, amount: number, currency: string, optionCode?: string, quotedByUserId?: string, quotedByName?: string, rank?: number, isTopThree?: boolean }} PriceOption */

/** @typedef {{ lineItemId: string, description: string, quantity: number, options: PriceOption[], topThreeOptions: PriceOption[], defaultSelectedKey: string, totalQuoteCount: number }} EnquiryPriceSelectionRow */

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

import {
  priceOptionCodeOnly,
  quotationPriceOptionSubtitle,
  mergeComplianceTagsFromRecord,
} from '../pages/enquiries/enquiryShared'

/** Synthetic line id prefix for enquiry additional-service tags without a pricing line item row. */
export const ADDITIONAL_SERVICE_LINE_PREFIX = 'additional-service:'

/**
 * @param {string} tag
 */
export function additionalServiceLineId(tag) {
  return `${ADDITIONAL_SERVICE_LINE_PREFIX}${encodeURIComponent(String(tag || '').trim())}`
}

/**
 * @param {string} description
 * @param {string} tag
 */
export function lineDescriptionMatchesServiceTag(description, tag) {
  const d = String(description || '').trim().toLowerCase()
  const t = String(tag || '').trim().toLowerCase()
  if (!d || !t) return false
  return d === t || d.includes(t) || t.includes(d)
}

/**
 * @param {Record<string, Record<string, unknown[]>>} [pricingByUser]
 * @param {string} lineItemId
 */
function pricingLineHasQuotes(pricingByUser, lineItemId) {
  if (!pricingByUser || !lineItemId) return false
  for (const byLine of Object.values(pricingByUser)) {
    const rows = byLine?.[lineItemId]
    if (!Array.isArray(rows)) continue
    if (rows.some((p) => Number(p?.amount) > 0 || String(p?.label || '').trim())) return true
  }
  return false
}

/**
 * Pricing line items plus additional-service tags not already covered by a line description.
 * @param {{ lineItems?: { id?: string, description?: string, quantity?: number }[], additionalServiceTags?: string[], insuranceRequired?: string, customsClearanceOrigin?: string, customsClearanceDestination?: string }} enquiry
 */
export function collectEnquiryLinesForDocument(enquiry) {
  const lineItems = enquiry?.lineItems || []
  const tags = mergeComplianceTagsFromRecord(enquiry || {})
  const matchedTags = new Set()

  /** @type {{ lineItemId: string, description: string, quantity: number, kind: 'lineItem' | 'additionalService' }[]} */
  const rows = lineItems.map((li, lineIdx) => {
    const description = String(li.description || '').trim() || 'Line item'
    for (const tag of tags) {
      if (lineDescriptionMatchesServiceTag(description, tag)) matchedTags.add(tag)
    }
    return {
      lineItemId: li.id || `line-${lineIdx}`,
      description,
      quantity: Math.max(1, Number(li.quantity) || 1),
      kind: 'lineItem',
    }
  })

  for (const tag of tags) {
    if (matchedTags.has(tag)) continue
    rows.push({
      lineItemId: additionalServiceLineId(tag),
      description: String(tag).trim(),
      quantity: 1,
      kind: 'additionalService',
    })
  }

  return rows
}

/**
 * Resolve where pricing quotes live for a document row (direct id or matching line item for services).
 * @param {{ lineItems?: { id?: string, description?: string }[], pricingByUser?: Record<string, Record<string, unknown[]>> }} enquiry
 * @param {{ lineItemId: string, description: string, kind: 'lineItem' | 'additionalService' }} row
 */
function resolvePricingLineItemId(enquiry, row) {
  if (pricingLineHasQuotes(enquiry?.pricingByUser, row.lineItemId)) return row.lineItemId
  if (row.kind === 'lineItem') return row.lineItemId

  for (const li of enquiry?.lineItems || []) {
    if (!li?.id) continue
    if (!lineDescriptionMatchesServiceTag(li.description, row.description)) continue
    if (pricingLineHasQuotes(enquiry?.pricingByUser, li.id)) return li.id
  }
  return row.lineItemId
}

/**
 * @param {{ id?: string, name?: string, email?: string }[]} users
 * @returns {Record<string, string>}
 */
export function buildUserNameById(users) {
  /** @type {Record<string, string>} */
  const map = {}
  for (const u of users || []) {
    if (!u?.id) continue
    map[u.id] = String(u.name || u.email || u.id).trim()
  }
  return map
}

/**
 * Collect pricing rows for an enquiry line across all assigned pricing users (flat list).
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
 * Consolidate all pricing users' quotes for one line; each user keeps their own Option A/B sequence.
 * @param {Record<string, Record<string, { id?: string, label?: string, amount?: number, currency?: string }[]>>} pricingByUser
 * @param {string} lineItemId
 * @param {Record<string, string>} [userNameById]
 * @returns {PriceOption[]}
 */
export function collectConsolidatedPriceOptions(pricingByUser, lineItemId, userNameById = {}) {
  /** @type {PriceOption[]} */
  const out = []
  if (!pricingByUser || !lineItemId) return out

  for (const [userId, byLine] of Object.entries(pricingByUser)) {
    const rows = byLine?.[lineItemId]
    if (!Array.isArray(rows)) continue
    const quotedByName = userNameById[userId] || userId

    rows.forEach((p, index) => {
      const amount = Number(p.amount) || 0
      if (amount <= 0 && !String(p.label || '').trim()) return

      const optionCode = priceOptionCodeOnly(index, p.label)
      const label = String(p.label || '').trim() || optionCode

      out.push({
        key: p.id ? `id:${p.id}` : `u:${userId}:i:${index}`,
        id: p.id,
        label,
        optionCode,
        quotedByUserId: userId,
        quotedByName,
        amount,
        currency: p.currency ? String(p.currency) : 'USD',
      })
    })
  }

  const sorted = out.sort((a, b) => a.amount - b.amount || a.label.localeCompare(b.label))
  return sorted.map((opt, idx) => ({
    ...opt,
    rank: idx + 1,
    isTopThree: idx < 3,
  }))
}

/**
 * @param {PriceOption[]} options
 * @returns {PriceOption[]}
 */
export function topThreePriceOptions(options) {
  return (options || []).filter((o) => o.isTopThree).slice(0, 3)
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
 * @param {Record<string, string>} [userNameById]
 * @returns {EnquiryPriceSelectionRow[]}
 */
export function buildEnquiryPriceSelectionRows(enquiry, userNameById = {}) {
  const docLines = collectEnquiryLinesForDocument(enquiry)
  return docLines.map((row) => {
    const pricingLineItemId = resolvePricingLineItemId(enquiry, row)
    const options = collectConsolidatedPriceOptions(enquiry.pricingByUser, pricingLineItemId, userNameById)
    const defaultSelectedKey = pickMinimumPriceOptionKey(options) || options[0]?.key || ''
    return {
      lineItemId: row.lineItemId,
      description: row.description,
      quantity: row.quantity,
      options,
      topThreeOptions: topThreePriceOptions(options),
      totalQuoteCount: options.length,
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
export function defaultEnquiryPriceSelections(enquiry, userNameById = {}) {
  /** @type {Record<string, string>} */
  const out = {}
  for (const row of buildEnquiryPriceSelectionRows(enquiry, userNameById)) {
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
export function documentLineItemsFromEnquirySelections(enquiry, selectionsByLineId = {}, userNameById = {}) {
  const rows = buildEnquiryPriceSelectionRows(enquiry, userNameById)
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
    const priceOptionLabel = quotationLinePriceSubtitle(opt, row.description)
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
export function enquiryToDocumentLineItems(enquiry, userNameById = {}) {
  return documentLineItemsFromEnquirySelections(enquiry, defaultEnquiryPriceSelections(enquiry, userNameById), userNameById)
}

/**
 * Subtitle shown under quotation item name after price selection (e.g. "Option A quoted by Jane").
 * @param {PriceOption} opt
 * @param {string} [lineDescription]
 */
export function quotationLinePriceSubtitle(opt, lineDescription = '') {
  if (!opt) return ''
  const code = opt.optionCode || priceOptionCodeOnly(0, opt.label)
  if (opt.quotedByName) {
    return quotationPriceOptionSubtitle(code, opt.quotedByName)
  }
  return priceOptionDisplayLabel(opt.label, lineDescription) || code || ''
}

/**
 * Keep UI-only priceOptionLabel on items returned from API (API stores name/qty/price only).
 * @param {DocLineItem[]} apiItems
 * @param {DocLineItem[]} sourceItems
 */
export function mergeQuotationItemLabels(apiItems, sourceItems) {
  return (apiItems || []).map((it, i) => {
    const label = sourceItems[i]?.priceOptionLabel
    return label ? { ...it, priceOptionLabel: label } : it
  })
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
  const quotedByInName = name.match(/^(Option\s+[A-Z0-9]+)\s+quoted\s+by\s+(.+)$/i)
  if (quotedByInName) {
    return {
      ...row,
      name: String(row.name || '').trim(),
      priceOptionLabel: `${quotedByInName[1]} quoted by ${quotedByInName[2].trim()}`,
    }
  }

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
