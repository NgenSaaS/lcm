/**
 * Shared vocabulary and pure helpers for the enquiry-automation screens. Values mirror the backend
 * (`lcm_enquiry::automation`): bucket codes, draft statuses, classification codes and
 * `ExtractedEnquiry` field names (camelCase).
 */

export const BUCKETS = [
  { code: 'pending', label: 'Pending review' },
  { code: 'needs_clarification', label: 'Needs clarification' },
  { code: 'incomplete', label: 'Missing details' },
  { code: 'low_confidence', label: 'Low confidence' },
  { code: 'duplicates', label: 'Duplicates' },
  { code: 'auto_approved', label: 'Auto-approved' },
  { code: 'approved', label: 'Approved' },
  { code: 'rejected', label: 'Rejected' },
]

export const STATUS_META = {
  PENDING_REVIEW: { label: 'Pending review', tone: 'blue' },
  NEEDS_CLARIFICATION: { label: 'Needs clarification', tone: 'yellow' },
  APPROVED: { label: 'Approved', tone: 'green' },
  AUTO_APPROVED: { label: 'Auto-approved', tone: 'green' },
  REJECTED: { label: 'Rejected', tone: 'red' },
  DUPLICATE: { label: 'Duplicate', tone: 'violet' },
}

/** Drafts in these statuses can still be edited and decided. */
export const OPEN_STATUSES = ['PENDING_REVIEW', 'NEEDS_CLARIFICATION', 'DUPLICATE']

export const CLASSIFICATION_LABELS = {
  NEW_FREIGHT_ENQUIRY: 'New freight enquiry',
  NEW_SALES_LEAD: 'New sales lead',
  QUOTATION_REQUEST: 'Quotation request',
  EXISTING_ENQUIRY_FOLLOW_UP: 'Follow-up',
  RATE_NEGOTIATION: 'Rate negotiation',
  SHIPMENT_STATUS_REQUEST: 'Status request',
  BOOKING_CONFIRMATION: 'Booking confirmation',
  GENERAL_COMMUNICATION: 'General',
  SPAM_IRRELEVANT: 'Spam',
}

export const CHANNEL_LABELS = { email: 'E-mail', whatsapp: 'WhatsApp', sms: 'SMS' }

const opt = (values) => values.map((v) => ({ value: v, label: v }))

/**
 * Editable extracted fields, grouped for the review form. `type` drives parsing:
 * text | number | integer | date | select | list.
 */
export const FIELD_GROUPS = [
  {
    title: 'Route',
    fields: [
      { key: 'direction', label: 'Direction', type: 'select', options: opt(['import', 'export', 'domestic']) },
      { key: 'transportMode', label: 'Mode', type: 'select', options: opt(['sea', 'air', 'road', 'multimodal']), mandatory: true },
      { key: 'origin', label: 'Origin', type: 'text', mandatory: true },
      { key: 'originCountry', label: 'Origin country (ISO)', type: 'text', maxLength: 2 },
      { key: 'destination', label: 'Destination', type: 'text', mandatory: true },
      { key: 'destinationCountry', label: 'Destination country (ISO)', type: 'text', maxLength: 2 },
      { key: 'pol', label: 'Port of loading', type: 'text' },
      { key: 'pod', label: 'Port of discharge', type: 'text' },
    ],
  },
  {
    title: 'Cargo',
    fields: [
      { key: 'commodity', label: 'Commodity', type: 'text', mandatory: true },
      { key: 'loadType', label: 'Load type', type: 'select', options: opt(['FCL', 'LCL', 'FTL', 'LTL', 'Break-bulk', 'Charter']) },
      { key: 'containerType', label: 'Container type', type: 'text' },
      { key: 'containerQuantity', label: 'Containers', type: 'integer' },
      { key: 'grossWeightKg', label: 'Gross weight (kg)', type: 'number' },
      { key: 'volumeCbm', label: 'Volume (cbm)', type: 'number' },
      { key: 'packages', label: 'Packages', type: 'integer' },
      { key: 'dimensions', label: 'Dimensions', type: 'text' },
    ],
  },
  {
    title: 'Commercial',
    fields: [
      { key: 'incoterms', label: 'Incoterms', type: 'text', maxLength: 3 },
      { key: 'cargoReadyDate', label: 'Cargo ready', type: 'date' },
      { key: 'shipmentDate', label: 'Shipment date', type: 'date' },
      { key: 'quotationDeadline', label: 'Quote needed by', type: 'date' },
      { key: 'targetRate', label: 'Target rate', type: 'number' },
      { key: 'currency', label: 'Currency', type: 'text', maxLength: 3 },
      { key: 'requiredServices', label: 'Services (comma-separated)', type: 'list' },
    ],
  },
  {
    title: 'Contact & notes',
    fields: [
      { key: 'contactName', label: 'Contact name', type: 'text' },
      { key: 'contactEmail', label: 'Contact e-mail', type: 'text' },
      { key: 'contactPhone', label: 'Contact phone', type: 'text' },
      { key: 'specialInstructions', label: 'Special instructions', type: 'textarea' },
      { key: 'summary', label: 'Summary', type: 'textarea' },
    ],
  },
]

export const ALL_FIELDS = FIELD_GROUPS.flatMap((g) => g.fields)

const FIELD_LABEL = Object.fromEntries(ALL_FIELDS.map((f) => [f.key, f.label]))

/** Human label for a backend field name (missing-field codes use the same names). */
export function fieldLabel(key) {
  if (key === 'cargoQuantity') return 'Cargo quantity (weight, volume, containers or packages)'
  return FIELD_LABEL[key] || key
}

/** Draft `extracted` JSON → string values for controlled inputs. */
export function toFormValues(extracted = {}) {
  const out = {}
  for (const f of ALL_FIELDS) {
    const v = extracted?.[f.key]
    if (v == null) out[f.key] = ''
    else if (f.type === 'list') out[f.key] = Array.isArray(v) ? v.join(', ') : String(v)
    else out[f.key] = String(v)
  }
  return out
}

const isIsoShaped = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s)

/** True for a real calendar date in YYYY-MM-DD form. */
export function isValidIsoDate(s) {
  if (!isIsoShaped(String(s || ''))) return false
  const [y, m, d] = String(s).split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

/**
 * A date field shows the date picker for empty or ISO values; a date the client wrote another
 * way ("28 Nov") is shown as text so the reviewer sees it (a date input would render it blank).
 */
export function dateInputType(value) {
  const v = String(value ?? '').trim()
  return !v || isIsoShaped(v) ? 'date' : 'text'
}

/**
 * Form strings → `ExtractedEnquiry` payload. Empty strings become null (never invented values);
 * numbers that do not parse are reported in `errors` instead of being sent.
 */
export function fromFormValues(values = {}, base = {}) {
  const extracted = { ...base }
  const errors = {}
  for (const f of ALL_FIELDS) {
    const raw = String(values[f.key] ?? '').trim()
    if (f.type === 'list') {
      extracted[f.key] = raw ? raw.split(',').map((s) => s.trim()).filter(Boolean) : []
      continue
    }
    if (!raw) {
      extracted[f.key] = null
      continue
    }
    if (f.type === 'number' || f.type === 'integer') {
      const n = Number(raw.replace(/,/g, ''))
      if (!Number.isFinite(n) || n < 0 || (f.type === 'integer' && !Number.isInteger(n))) {
        errors[f.key] = f.type === 'integer' ? 'Enter a whole number' : 'Enter a number'
        extracted[f.key] = null
      } else {
        extracted[f.key] = n
      }
      continue
    }
    if (f.type === 'date' && isIsoShaped(raw) && !isValidIsoDate(raw)) {
      // An ISO-looking date must be a real one; other text is kept as the client wrote it
      // ("28 Nov", "early next month") — the enquiry stores it as text and nothing is guessed.
      errors[f.key] = 'Not a valid date'
      extracted[f.key] = null
      continue
    }
    extracted[f.key] = f.maxLength === 2 || f.maxLength === 3 ? raw.toUpperCase() : raw
  }
  return { extracted, errors }
}

/** Mirrors `ExtractedEnquiry::missing_mandatory` so the form can warn before saving. */
export function missingMandatory(x = {}) {
  const has = (v) => v != null && String(v).trim() !== ''
  const missing = []
  if (!has(x.origin) && !has(x.pol)) missing.push('origin')
  if (!has(x.destination) && !has(x.pod)) missing.push('destination')
  if (!has(x.transportMode)) missing.push('transportMode')
  if (!has(x.commodity)) missing.push('commodity')
  if (![x.grossWeightKg, x.volumeCbm, x.containerQuantity, x.packages].some(has)) missing.push('cargoQuantity')
  return missing
}

export function formatConfidence(c) {
  if (c == null || Number.isNaN(Number(c))) return '—'
  return `${Math.round(Number(c) * 100)}%`
}

export function confidenceTone(c) {
  if (c == null) return 'neutral'
  if (c >= 0.85) return 'green'
  if (c >= 0.7) return 'yellow'
  return 'red'
}

/** Short route line for list rows. */
export function routeLine(x = {}) {
  const from = x.origin || x.pol
  const to = x.destination || x.pod
  if (!from && !to) return ''
  return `${from || '?'} → ${to || '?'}`
}

export function apiErrorMessage(err, fallback = 'Something went wrong') {
  const d = err?.response?.data?.detail
  if (typeof d === 'string' && d) return d
  return err?.message || fallback
}

export function isConflict(err) {
  return err?.response?.status === 409
}

export function formatWhen(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

/** Managers (admin / boss / super user) see team-wide data and manage policies. */
export function isAutomationManager(role, isSuperUser = false) {
  return role === 'admin' || role === 'boss' || Boolean(isSuperUser)
}

/** Validate the form and build the API body; returns { body } or { error }. */
export function buildPolicyBody(f) {
  const int = (v) => (String(v).trim() === '' ? NaN : Number(v))
  const threshold = int(f.pendingThreshold)
  const pct = int(f.minConfidencePct)
  if (!Number.isInteger(threshold) || threshold < 0) return { error: 'Pending threshold must be a whole number ≥ 0' }
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return { error: 'Minimum confidence must be between 0 and 100%' }
  if (f.scope === 'branch' && !f.branchId) return { error: 'Choose a branch' }
  if (f.scope === 'user' && !f.userId) return { error: 'Choose a sales member' }
  if (!f.eligibleCategories.length) return { error: 'Choose at least one eligible category' }
  for (const k of ['gracePeriodMinutes', 'maxBatchSize', 'maxApprovalsPerRun', 'maxRetries']) {
    const n = int(f[k])
    if (!Number.isInteger(n) || n < 0) return { error: 'Limits must be whole numbers ≥ 0' }
  }
  return {
    body: {
      scope: f.scope,
      branchId: f.scope === 'branch' ? f.branchId : null,
      userId: f.scope === 'user' ? f.userId : null,
      enabled: Boolean(f.enabled),
      pendingThreshold: threshold,
      minConfidence: pct / 100,
      requireMandatoryFields: Boolean(f.requireMandatoryFields),
      eligibleCategories: f.eligibleCategories,
      gracePeriodMinutes: int(f.gracePeriodMinutes),
      maxBatchSize: Math.max(1, int(f.maxBatchSize)),
      maxApprovalsPerRun: Math.max(1, int(f.maxApprovalsPerRun)),
      maxRetries: int(f.maxRetries),
    },
  }
}
