import { asArray, finiteNum, str } from '../utils/safe'

export const STATUS_OPTIONS = ['New', 'In Progress', 'Quoted', 'Closed'] as const
export type EnquiryStatus = (typeof STATUS_OPTIONS)[number]

export const ENQUIRY_TEMPLATE_OPTIONS = [
  { value: 'sea_export', label: 'Sea export' },
  { value: 'sea_import', label: 'Sea import' },
  { value: 'air_export', label: 'Air export' },
  { value: 'air_import', label: 'Air import' },
  { value: 'road_export', label: 'Road export' },
  { value: 'road_import', label: 'Road import' },
  { value: 'multimodal_export', label: 'Multimodal export' },
  { value: 'multimodal_import', label: 'Multimodal import' },
  { value: 'others', label: 'Others' },
] as const

const TEMPLATE_SERVICE_SHIPMENT: Record<string, { serviceType: string; shipmentType: string }> = {
  sea_export: { serviceType: 'sea', shipmentType: 'export' },
  sea_import: { serviceType: 'sea', shipmentType: 'import' },
  air_export: { serviceType: 'air', shipmentType: 'export' },
  air_import: { serviceType: 'air', shipmentType: 'import' },
  road_export: { serviceType: 'road', shipmentType: 'export' },
  road_import: { serviceType: 'road', shipmentType: 'import' },
  multimodal_export: { serviceType: 'multimodal', shipmentType: 'export' },
  multimodal_import: { serviceType: 'multimodal', shipmentType: 'import' },
  others: { serviceType: 'sea', shipmentType: 'export' },
}

export function getServiceShipmentForTemplate(templateId: string) {
  return TEMPLATE_SERVICE_SHIPMENT[templateId] || TEMPLATE_SERVICE_SHIPMENT.others
}

export function templateLabel(id: unknown): string {
  const found = ENQUIRY_TEMPLATE_OPTIONS.find((o) => o.value === id)
  return found?.label || str(id, '—')
}

export function clientLabel(row: Record<string, any> | null | undefined, fallback?: string): string {
  if (!row) return fallback || '—'
  return str(row.clientName || row.clientCompanyName || row.companyName, fallback || '—')
}

export function laneLabel(row: Record<string, any> | null | undefined): string {
  if (!row) return '—'
  const origin =
    str(row.routePolText) ||
    [str(row.originPortCode), str(row.originCity)].filter(Boolean).join(' / ')
  const dest =
    str(row.routePodText) ||
    [str(row.destPortCode), str(row.destCity)].filter(Boolean).join(' / ')
  if (origin && dest) return `${origin} → ${dest}`
  return origin || dest || '—'
}

export function serviceLabel(row: Record<string, any> | null | undefined): string {
  if (!row) return '—'
  const tmpl = templateLabel(row.enquiryTemplate)
  if (row.enquiryTemplate) return tmpl
  const st = str(row.serviceType)
  const sh = str(row.shipmentType)
  if (st && sh) return `${st} ${sh}`
  return st || sh || '—'
}

export function targetBudgetValue(row: Record<string, any> | null | undefined): number {
  if (!row) return 0
  return finiteNum(row.targetBudget ?? row.expectedValue)
}

export function enquiryDisplayId(row: Record<string, any> | null | undefined): string {
  if (!row) return '—'
  return str(row.enquiryId || row.id, '—')
}

export function newLineId() {
  return `li_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export type CompactEnquiryDraft = {
  clientId: string
  enquiryTemplate: string
  origin: string
  dest: string
  cargoSummary: string
  notes: string
  targetBudget: string
}

/** Compact field-app subset of web `buildEnquiryPayload` — not the full desktop form. */
export function buildCompactEnquiryPayload(draft: CompactEnquiryDraft) {
  const { serviceType, shipmentType } = getServiceShipmentForTemplate(draft.enquiryTemplate)
  const cargo = draft.cargoSummary.trim()
  const budget = draft.targetBudget.trim() ? Number(draft.targetBudget) : undefined
  const origin = draft.origin.trim()
  const dest = draft.dest.trim()
  const notes = draft.notes.trim()
  return {
    clientId: draft.clientId,
    enquiryTemplate: draft.enquiryTemplate,
    serviceType,
    shipmentType,
    originCity: origin,
    destCity: dest,
    routePolText: origin || undefined,
    routePodText: dest || undefined,
    commodityDescription: cargo || undefined,
    description: cargo || undefined,
    notes: notes || undefined,
    internalNotes: notes || undefined,
    targetBudget: Number.isFinite(budget) ? budget : undefined,
    expectedValue: Number.isFinite(budget) ? budget : 0,
    status: 'New',
    lineItems: cargo
      ? [
          {
            id: newLineId(),
            description: cargo,
            quantity: 1,
            assignedPricingUserIds: [],
          },
        ]
      : [],
    assignedPricingUserIds: [] as string[],
    pricingByUser: {},
  }
}

export type EnquiryLineDraft = {
  id: string
  description: string
  quantity: string
  assignedPricingUserIds: string[]
}

export type SteppedEnquiryDraft = CompactEnquiryDraft & {
  lineItems: EnquiryLineDraft[]
  assignedPricingUserIds: string[]
}

export function emptyEnquiryLine(description = ''): EnquiryLineDraft {
  return { id: newLineId(), description, quantity: '1', assignedPricingUserIds: [] }
}

export function emptySteppedDraft(): SteppedEnquiryDraft {
  return {
    clientId: '',
    enquiryTemplate: 'sea_export',
    origin: '',
    dest: '',
    cargoSummary: '',
    notes: '',
    targetBudget: '',
    lineItems: [emptyEnquiryLine()],
    assignedPricingUserIds: [],
  }
}

export function draftFromEnquiry(enquiry: Record<string, any>): SteppedEnquiryDraft {
  const lines = asArray<Record<string, any>>(enquiry.lineItems)
  return {
    clientId: str(enquiry.clientId),
    enquiryTemplate: str(enquiry.enquiryTemplate, 'sea_export'),
    origin: str(enquiry.routePolText || enquiry.originCity),
    dest: str(enquiry.routePodText || enquiry.destCity),
    cargoSummary: str(enquiry.commodityDescription || enquiry.description),
    notes: str(enquiry.internalNotes || enquiry.notes),
    targetBudget: enquiry.targetBudget != null ? String(enquiry.targetBudget) : '',
    lineItems: lines.length
      ? lines.map((li) => ({
          id: str(li.id, newLineId()),
          description: str(li.description),
          quantity: String(li.quantity ?? 1),
          assignedPricingUserIds: asArray<string>(li.assignedPricingUserIds).map(String),
        }))
      : [emptyEnquiryLine(str(enquiry.commodityDescription || enquiry.description))],
    assignedPricingUserIds: asArray<string>(enquiry.assignedPricingUserIds).map(String),
  }
}

export function buildSteppedEnquiryPayload(draft: SteppedEnquiryDraft, status?: string) {
  const base = buildCompactEnquiryPayload(draft)
  const assigned = [...new Set(draft.assignedPricingUserIds.filter(Boolean))]
  const lines = draft.lineItems.filter((l) => l.description.trim())
  const lineItems = (lines.length
    ? lines
    : draft.cargoSummary.trim()
      ? [{ id: newLineId(), description: draft.cargoSummary.trim(), quantity: '1', assignedPricingUserIds: assigned }]
      : []
  ).map((li) => ({
    id: li.id || newLineId(),
    description: li.description.trim(),
    quantity: Number(li.quantity) || 1,
    assignedPricingUserIds: li.assignedPricingUserIds.length ? li.assignedPricingUserIds : assigned,
  }))
  return {
    ...base,
    status: status || base.status,
    lineItems,
    assignedPricingUserIds: assigned,
  }
}

export function enquiryHasPrices(enquiry: Record<string, any> | null | undefined) {
  if (!enquiry) return false
  const byUser = enquiry.pricingByUser || {}
  return Object.values(byUser).some((byLine) =>
    Object.values((byLine as Record<string, unknown>) || {}).some((rows) =>
      asArray<Record<string, any>>(rows).some((r) => Number(r.amount) > 0),
    ),
  )
}

export function collectPricingAssignmentUserIds(enquiry: Record<string, any> | null): string[] {
  if (!enquiry) return []
  const set = new Set<string>(asArray<string>(enquiry.assignedPricingUserIds).filter(Boolean))
  for (const li of asArray<Record<string, any>>(enquiry.lineItems)) {
    for (const id of asArray<string>(li.assignedPricingUserIds)) {
      if (id) set.add(id)
    }
  }
  return [...set]
}

export function canPriceLineItem(
  enquiry: Record<string, any> | null,
  userId: string,
  lineItemId: string,
): boolean {
  if (!enquiry || !userId || !lineItemId) return false
  const li = asArray<Record<string, any>>(enquiry.lineItems).find((l) => String(l.id) === lineItemId)
  if (!li) return false
  const lineIds = asArray<string>(li.assignedPricingUserIds)
  if (lineIds.length > 0) return lineIds.includes(userId)
  return asArray<string>(enquiry.assignedPricingUserIds).includes(userId)
}

export function pricingUserHasAnyLineAccess(
  enquiry: Record<string, any> | null,
  userId: string,
): boolean {
  if (!enquiry || !userId) return false
  if (asArray<string>(enquiry.assignedPricingUserIds).includes(userId)) return true
  return asArray<Record<string, any>>(enquiry.lineItems).some((li) => {
    const ids = asArray<string>(li.assignedPricingUserIds)
    return ids.length > 0 && ids.includes(userId)
  })
}

export function visiblePricingLines(enquiry: Record<string, any> | null, userId: string) {
  if (!enquiry || !userId) return []
  return asArray<Record<string, any>>(enquiry.lineItems).filter((li) =>
    canPriceLineItem(enquiry, userId, String(li.id)),
  )
}

export function priceOptionSequenceCode(index: number) {
  const i = Math.max(0, Number(index) || 0)
  if (i < 26) return String.fromCharCode(65 + i)
  return String(i + 1)
}

export function defaultPriceOptionLabel(index: number, lineDescription?: string) {
  const code = priceOptionSequenceCode(index)
  const item = String(lineDescription || '').trim() || 'Line item'
  return `Option ${code} — ${item}`
}

export function relabelUserPriceRows<T extends Record<string, any>>(
  rows: T[],
  lineDescription?: string,
): T[] {
  return asArray<T>(rows).map((r, idx) => ({
    ...r,
    label: defaultPriceOptionLabel(idx, lineDescription),
  }))
}

export function getPricesForLine(
  enquiry: Record<string, any> | null,
  userId: string,
  lineItemId: string,
) {
  const byUser = enquiry?.pricingByUser?.[userId]
  if (!byUser) return []
  return asArray<Record<string, any>>(byUser[lineItemId])
}

export function statusCounts(enquiries: Record<string, any>[]) {
  const counts: Record<string, number> = {}
  for (const s of STATUS_OPTIONS) counts[s] = 0
  for (const e of asArray<Record<string, any>>(enquiries)) {
    const s = String(e.status || 'New')
    counts[s] = (counts[s] || 0) + 1
  }
  return counts
}
