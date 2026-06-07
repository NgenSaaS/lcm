import { format, parseISO, isValid } from 'date-fns'
import { getPublicSiteOrigin } from './publicSiteUrl'
import { downloadCsv, rowsToCsv, entityInDateRange, rangeFromInputs, getRangeFromPreset, resolveEnquirySalesUserId, getSalesTeamUsers } from '../utils/reporting'
import * as crmApi from './crmApi'
import { isApiMode } from './apiMode'

export function entityPageUrl(path) {
  const origin = getPublicSiteOrigin()
  if (!origin) return path
  return `${origin}${path.startsWith('/') ? path : `/${path}`}`
}

export function formatExportDate(raw) {
  if (!raw) return ''
  try {
    const d = typeof raw === 'string' ? parseISO(raw) : new Date(raw)
    return isValid(d) ? format(d, 'dd MMM yyyy') : String(raw)
  } catch {
    return String(raw ?? '')
  }
}

export function formatMoney(n) {
  const v = Number(n)
  if (!Number.isFinite(v)) return ''
  return v.toFixed(2)
}

const SHIPMENT_LABELS = {
  export: 'Export',
  import: 'Import',
  domestic: 'Domestic',
}

const SERVICE_LABELS = {
  sea: 'Sea freight',
  air: 'Air freight',
  road: 'Road freight',
  rail: 'Rail freight',
  multimodal: 'Multimodal',
}

export function humanizeCode(value, map = {}) {
  const s = String(value ?? '').trim()
  if (!s) return ''
  if (map[s]) return map[s]
  return s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

export async function fetchAllListRows(fetchPage, { pageSize = 500, maxRows = 15000 } = {}) {
  const all = []
  let cursor
  let offset = 0
  while (all.length < maxRows) {
    const page = await fetchPage({
      limit: pageSize,
      offset: cursor ? 0 : offset,
      cursor: cursor || undefined,
    })
    all.push(...(page.items || []))
    if (!page.hasMore && !page.nextCursor) break
    if (page.nextCursor) cursor = page.nextCursor
    else offset += page.items?.length || 0
    if (!page.items?.length) break
  }
  return all
}

function applyExportFilters(rows, { range, salesUserId, salesTeamUsers, status, getDate, matchSales }) {
  let out = [...(rows || [])]
  if (range?.from || range?.to) {
    out = out.filter((r) => entityInDateRange(r, range, getDate))
  }
  if (status) {
    out = out.filter((r) => String(r.status || r.paymentStatus || '') === status)
  }
  if (salesUserId && matchSales) {
    out = out.filter((r) => matchSales(r, salesUserId, salesTeamUsers))
  }
  return out
}

function clientName(clients, clientId) {
  const c = (clients || []).find((x) => x.id === clientId)
  return c?.companyName || c?.clientName || ''
}

function userName(users, userId) {
  const u = (users || []).find((x) => x.id === userId)
  return u?.name || ''
}

export function buildClientsExportRows(rows) {
  return rows.map((r) => ({
    'Company name': r.companyName || '',
    'Contact name': r.clientName || '',
    Email: r.email || '',
    Phone: r.phone || '',
    City: r.city || '',
    Country: r.country || '',
    Status: r.status || '',
    'Created date': formatExportDate(r.createdAt),
    'Open in CRM': entityPageUrl(`/clients/${r.id}`),
  }))
}

export function buildEnquiriesExportRows(rows, { clients = [], users = [] } = {}) {
  const team = getSalesTeamUsers(users)
  return rows.map((r) => {
    const salesId = resolveEnquirySalesUserId(r, team)
    return {
      Reference: r.enquiryId || r.id || '',
      Client: clientName(clients, r.clientId),
      Status: r.status || '',
      'Service type': humanizeCode(r.serviceType, SERVICE_LABELS),
      Origin: [r.originCity, r.originCountry].filter(Boolean).join(', '),
      Destination: [r.destCity, r.destCountry].filter(Boolean).join(', '),
      'Sales owner': userName(users, salesId) || r.salesPersonAssigned || r.assignedTo || '',
      'Created date': formatExportDate(r.createdAt),
      'Open in CRM': entityPageUrl(`/enquiries/${r.id}`),
    }
  })
}

export function buildQuotationsExportRows(rows, { clients = [] } = {}) {
  return rows.map((r) => ({
    'Quote reference': r.quoteId || r.id || '',
    Client: clientName(clients, r.clientId),
    Status: r.status || '',
    'Final amount': formatMoney(r.finalAmount),
    Currency: r.currency || '',
    'Valid until': formatExportDate(r.validUntil),
    'Created date': formatExportDate(r.createdAt),
    'Open in CRM': entityPageUrl(`/quotations/${r.id}`),
  }))
}

export function buildInvoicesExportRows(rows, { clients = [] } = {}) {
  return rows.map((r) => ({
    'Invoice reference': r.invoiceId || r.id || '',
    Client: clientName(clients, r.clientId),
    'Payment status': r.paymentStatus || '',
    'Total amount': formatMoney(r.totalAmount),
    'Paid amount': formatMoney(r.paidAmount),
    'Due date': formatExportDate(r.dueDate),
    'Created date': formatExportDate(r.createdAt),
    'Open in CRM': entityPageUrl(`/invoices/${r.id}`),
  }))
}

export function buildShipmentsExportRows(rows) {
  return rows.map((r) => ({
    'Tracking reference': r.trackingPublicId || r.trackingNumber || r.id || '',
    'Invoice reference': r.invoiceId || '',
    Status: humanizeCode(r.trackingStatus || r.status),
    Location: r.currentLocation || '',
    'Last updated': formatExportDate(r.updatedAt || r.lastUpdatedAt),
    'Open in CRM': r.trackingPublicId
      ? entityPageUrl(`/shipments/${r.trackingPublicId}`)
      : entityPageUrl('/shipments'),
  }))
}

export function buildUsersExportRows(rows) {
  return rows.map((r) => ({
    Name: r.name || '',
    Email: r.email || '',
    Role: humanizeCode(r.role),
    'Created date': formatExportDate(r.createdAt),
  }))
}

export const LIST_EXPORT_KINDS = {
  clients: {
    title: 'Clients',
    filePrefix: 'clients',
    statusLabel: 'Status',
    statusOptions: [
      { value: '', label: 'All statuses' },
      { value: 'Active', label: 'Active' },
      { value: 'Inactive', label: 'Inactive' },
    ],
    showStaffFilter: false,
    buildRows: buildClientsExportRows,
    getDate: (r) => r.createdAt,
  },
  enquiries: {
    title: 'Enquiries',
    filePrefix: 'enquiries',
    statusLabel: 'Enquiry status',
    statusOptions: [
      { value: '', label: 'All statuses' },
      { value: 'New', label: 'New' },
      { value: 'In Progress', label: 'In progress' },
      { value: 'Quoted', label: 'Quoted' },
      { value: 'Closed', label: 'Closed' },
    ],
    showStaffFilter: true,
    buildRows: (rows, ctx) => buildEnquiriesExportRows(rows, ctx),
    getDate: (r) => r.createdAt,
    matchSales: (r, salesUserId, team) => resolveEnquirySalesUserId(r, team) === salesUserId,
  },
  quotations: {
    title: 'Quotations',
    filePrefix: 'quotations',
    statusLabel: 'Quote status',
    statusOptions: [
      { value: '', label: 'All statuses' },
      { value: 'Draft', label: 'Draft' },
      { value: 'Sent', label: 'Sent' },
      { value: 'Accepted', label: 'Accepted' },
      { value: 'Rejected', label: 'Rejected' },
    ],
    showStaffFilter: true,
    buildRows: buildQuotationsExportRows,
    getDate: (r) => r.createdAt,
    matchSales: (r, salesUserId, team, { enquiries = [] } = {}) => {
      const enq = enquiries.find((e) => e.id === r.enquiryId)
      return enq ? resolveEnquirySalesUserId(enq, team) === salesUserId : false
    },
  },
  invoices: {
    title: 'Invoices',
    filePrefix: 'invoices',
    statusLabel: 'Payment status',
    statusOptions: [
      { value: '', label: 'All statuses' },
      { value: 'Pending', label: 'Pending' },
      { value: 'Partial', label: 'Partially paid' },
      { value: 'Paid', label: 'Paid' },
    ],
    showStaffFilter: true,
    buildRows: buildInvoicesExportRows,
    getDate: (r) => r.createdAt,
    matchSales: (r, salesUserId, team, { enquiries = [], quotations = [] } = {}) => {
      const q = quotations.find((x) => x.id === r.quoteId)
      const enq = q ? enquiries.find((e) => e.id === q.enquiryId) : null
      return enq ? resolveEnquirySalesUserId(enq, team) === salesUserId : false
    },
  },
  shipments: {
    title: 'Shipments',
    filePrefix: 'shipments',
    statusLabel: 'Status',
    statusOptions: [{ value: '', label: 'All statuses' }],
    showStaffFilter: false,
    buildRows: buildShipmentsExportRows,
    getDate: (r) => r.updatedAt || r.createdAt,
  },
  users: {
    title: 'Users',
    filePrefix: 'users',
    statusLabel: 'Role',
    statusOptions: [{ value: '', label: 'All roles' }],
    showStaffFilter: false,
    buildRows: buildUsersExportRows,
    getDate: (r) => r.createdAt,
  },
}

function objectRowsToCsv(rows) {
  if (!rows.length) return ''
  const headers = Object.keys(rows[0])
  const cols = headers.map((h) => ({ header: h, access: (r) => r[h] }))
  return rowsToCsv(cols, rows)
}

export function downloadExcelCsv(filename, rows) {
  downloadCsv(filename.endsWith('.csv') ? filename : `${filename}.csv`, objectRowsToCsv(rows))
}

export function resolveExportRange({ rangeMode, preset, fromStr, toStr }) {
  if (rangeMode === 'custom') return rangeFromInputs(fromStr, toStr)
  return getRangeFromPreset(preset || 'ytd')
}

/**
 * @param {keyof LIST_EXPORT_KINDS} kind
 */
export async function runListExport(kind, {
  rangeMode = 'preset',
  preset = 'ytd',
  fromStr = '',
  toStr = '',
  salesUserId = '',
  status = '',
  loadAllRows,
  storeRows = [],
  clients = [],
  enquiries = [],
  quotations = [],
  users = [],
}) {
  const cfg = LIST_EXPORT_KINDS[kind]
  if (!cfg) throw new Error(`Unknown export kind: ${kind}`)

  const range = resolveExportRange({ rangeMode, preset, fromStr, toStr })
  const salesTeamUsers = getSalesTeamUsers(users)

  let raw = isApiMode() && loadAllRows ? await loadAllRows() : [...storeRows]
  raw = applyExportFilters(raw, {
    range,
    salesUserId: salesUserId || '',
    salesTeamUsers,
    status: status || '',
    getDate: cfg.getDate,
    matchSales: cfg.matchSales
      ? (r, uid, team) => cfg.matchSales(r, uid, team, { enquiries, quotations })
      : null,
  })

  const exportRows = cfg.buildRows(raw, { clients, users, enquiries, quotations })
  const stamp = format(new Date(), 'yyyy-MM-dd')
  downloadExcelCsv(`${cfg.filePrefix}-export-${stamp}`, exportRows)
  return exportRows.length
}

export { REPORT_PRESETS } from '../utils/reporting'
