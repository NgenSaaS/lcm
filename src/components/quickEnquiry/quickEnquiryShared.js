import { nanoid } from 'nanoid'
import { resolveCountryCode } from '../../services/locationRegistry'
import { inferEnquiryTemplate } from '../../pages/enquiries/enquiryTemplateConfig'
import { buildEnquiryPayload, emptyEnquiry } from '../../pages/enquiries/enquiryShared'

export const QUICK_STEP_IDS = [
  'client',
  'direction',
  'mode',
  'route',
  'commodity',
  'packaging',
  'cargoSize',
  'when',
  'extras',
  'review',
]

export const QUICK_PACKAGING = [
  { value: 'pallets', label: 'Pallets' },
  { value: 'cartons', label: 'Cartons' },
  { value: 'sacks', label: 'Sacks' },
  { value: 'drums', label: 'Drums' },
  { value: 'loose', label: 'Loose' },
]

export const QUICK_COMMODITY_CHIPS = [
  'General cargo',
  'Textiles',
  'Electronics',
  'Food products',
  'Machinery',
  'Auto parts',
  'Chemicals',
]

export function emptyQuickEnquiryState() {
  return {
    clientId: '',
    shipmentType: '',
    serviceType: '',
    seaMode: 'FCL',
    roadMode: 'FTL',
    airMode: 'Standard',
    originCity: '',
    originCountry: '',
    destCity: '',
    destCountry: '',
    commodityDescription: '',
    packagingType: 'pallets',
    numPackages: '',
    grossWeightKg: '',
    volumeCbm: '',
    seaContainerCount: '',
    seaContainerType: '40HC',
    readyPreset: '',
    readyDate: '',
    expectedDeliveryDate: '',
    customsClearanceDestination: false,
    dangerousGoods: false,
    tempControlRequired: false,
    insuranceRequired: false,
    enquiryRemarks: '',
    skipCargoSize: false,
  }
}

/**
 * @param {Array<{ clientId?: string, createdAt?: string }>} enquiries
 * @param {Array<{ id: string, companyName?: string, name?: string }>} clients
 * @param {number} [limit]
 */
export function getRecentClients(enquiries, clients, limit = 5) {
  const order = []
  const seen = new Set()
  const sorted = [...(enquiries || [])].sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
  )
  for (const e of sorted) {
    const cid = e.clientId
    if (!cid || seen.has(cid)) continue
    const client = clients.find((c) => c.id === cid)
    if (!client) continue
    seen.add(cid)
    order.push(client)
    if (order.length >= limit) break
  }
  return order
}

/**
 * @param {Array<object>} enquiries
 * @param {string} clientId
 */
export function getLastEnquiryForClient(enquiries, clientId) {
  if (!clientId) return null
  return (
    [...(enquiries || [])]
      .filter((e) => e.clientId === clientId)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0] || null
  )
}

/**
 * @param {ReturnType<typeof emptyQuickEnquiryState>} state
 * @param {object | null} lastEnquiry
 */
export function applyLastEnquiryHints(state, lastEnquiry) {
  if (!lastEnquiry) return state
  return {
    ...state,
    shipmentType: lastEnquiry.shipmentType || state.shipmentType,
    serviceType: lastEnquiry.serviceType || state.serviceType,
    seaMode: lastEnquiry.modeType === 'LCL' ? 'LCL' : lastEnquiry.modeType === 'Break-bulk' ? 'Break-bulk' : 'FCL',
    originCity: lastEnquiry.originCity || state.originCity,
    originCountry: lastEnquiry.originCountry || state.originCountry,
    destCity: lastEnquiry.destCity || state.destCity,
    destCountry: lastEnquiry.destCountry || state.destCountry,
    packagingType: lastEnquiry.packagingType || state.packagingType,
  }
}

/**
 * @param {string} stepId
 * @param {ReturnType<typeof emptyQuickEnquiryState>} state
 */
export function validateQuickStep(stepId, state) {
  switch (stepId) {
    case 'client':
      if (!state.clientId) return 'Select a client'
      return null
    case 'direction':
      if (!state.shipmentType) return 'Choose import or export'
      return null
    case 'mode':
      if (!state.serviceType) return 'Choose air, sea, road, or multimodal'
      return null
    case 'route':
      if (!String(state.originCity || '').trim()) return 'Enter origin city'
      if (!String(state.destCity || '').trim()) return 'Enter destination city'
      return null
    case 'commodity':
      if (!String(state.commodityDescription || '').trim()) return 'Describe the cargo'
      return null
    case 'packaging': {
      const qty = Number(state.numPackages)
      if (!state.packagingType) return 'Choose packaging'
      if (!Number.isFinite(qty) || qty < 1) return 'Enter quantity (min 1)'
      return null
    }
    case 'cargoSize':
      if (state.skipCargoSize) return null
      if (state.serviceType === 'sea' && state.seaMode === 'FCL') {
        const n = Number(state.seaContainerCount)
        if (!Number.isFinite(n) || n < 1) return 'Enter number of containers'
        return null
      }
      if (!String(state.grossWeightKg || '').trim() && !String(state.volumeCbm || '').trim()) {
        return 'Enter weight (kg) and/or volume (CBM), or choose “Don’t know yet”'
      }
      return null
    case 'when':
      if (!state.readyPreset) return 'Choose when cargo is ready'
      if (state.readyPreset === 'date' && !state.readyDate) return 'Pick a ready date'
      return null
    default:
      return null
  }
}

function modeTypeForState(state) {
  if (state.serviceType === 'sea') return state.seaMode || 'FCL'
  if (state.serviceType === 'road') return state.roadMode || 'FTL'
  if (state.serviceType === 'air') return state.airMode || 'Standard'
  if (state.serviceType === 'multimodal') return state.seaMode || state.airMode || state.roadMode || 'FCL'
  return ''
}

function readyFieldsFromPreset(state) {
  const today = new Date().toISOString().slice(0, 10)
  switch (state.readyPreset) {
    case 'today':
      return { readyDate: today, cargoReadiness: 'Ready now' }
    case 'week':
      return { readyDate: '', cargoReadiness: 'This week' }
    case 'date':
      return { readyDate: state.readyDate, cargoReadiness: state.readyDate ? `Ready ${state.readyDate}` : 'Scheduled' }
    case 'unknown':
      return { readyDate: '', cargoReadiness: 'TBD' }
    default:
      return { readyDate: '', cargoReadiness: '' }
  }
}

/**
 * @param {ReturnType<typeof emptyQuickEnquiryState>} state
 * @param {Array<{ id: string, companyName?: string, name?: string, email?: string, phone?: string, contactPerson?: string, gstTaxId?: string }>} clients
 */
export function buildQuickEnquiryPayload(state, clients) {
  const client = clients.find((c) => c.id === state.clientId)
  const serviceType = state.serviceType
  const shipmentType = state.shipmentType
  const modeType = modeTypeForState(state)
  const template = inferEnquiryTemplate(serviceType, shipmentType)
  const { readyDate, cargoReadiness } = readyFieldsFromPreset(state)

  const originCountry = resolveCountryCode(state.originCountry) || String(state.originCountry || '').trim()
  const destCountry = resolveCountryCode(state.destCountry) || String(state.destCountry || '').trim()

  const commodity = String(state.commodityDescription || '').trim()
  const lineDesc = commodity.length > 80 ? `${commodity.slice(0, 77)}…` : commodity

  const base = emptyEnquiry()
  const form = {
    ...base,
    enquiryTemplate: template,
    serviceType,
    shipmentType,
    modeType,
    status: 'New',
    source: 'quick_bot',
    priority: 'Normal',
    clientId: state.clientId,
    customerCompanyName: client?.companyName || client?.name || '',
    contactPerson: client?.contactPerson || '',
    contactEmail: client?.email || '',
    contactPhone: client?.phone || '',
    gstTaxId: client?.gstTaxId || '',
    originCity: String(state.originCity || '').trim(),
    originCountry,
    destCity: String(state.destCity || '').trim(),
    destCountry,
    commodityDescription: commodity,
    packagingType: state.packagingType,
    numPackages: String(state.numPackages),
    grossWeightKg: state.skipCargoSize ? '' : String(state.grossWeightKg || ''),
    volumeCbm: state.skipCargoSize ? '' : String(state.volumeCbm || ''),
    seaContainerType: state.seaContainerType || '40HC',
    seaContainerCount: state.skipCargoSize ? '' : String(state.seaContainerCount || ''),
    seaLoadType: state.seaMode || 'FCL',
    roadLoadType: state.roadMode === 'LTL' ? 'part' : 'full',
    readyDate,
    cargoReadiness,
    expectedDeliveryDate: state.expectedDeliveryDate || '',
    dangerousGoods: state.dangerousGoods ? 'yes' : 'no',
    tempControlRequired: state.tempControlRequired ? 'yes' : 'no',
    insuranceRequired: state.insuranceRequired ? 'yes' : 'no',
    customsClearanceDestination: state.customsClearanceDestination ? 'yes' : 'no',
    enquiryRemarks: String(state.enquiryRemarks || '').trim(),
    lineItems: [{ id: nanoid(), description: lineDesc || 'Freight charges', quantity: 1, assignedPricingUserIds: [] }],
    cargoLines: [],
    pricingByUser: {},
  }

  if (state.skipCargoSize) {
    const note = 'Cargo weight/size TBD — captured via quick enquiry bot.'
    form.enquiryRemarks = [form.enquiryRemarks, note].filter(Boolean).join('\n')
  }

  return buildEnquiryPayload(form)
}

export function summarizeQuickEnquiry(state, clients) {
  const client = clients.find((c) => c.id === state.clientId)
  const modeLabel =
    state.serviceType === 'sea'
      ? `Sea · ${state.seaMode}`
      : state.serviceType === 'air'
        ? `Air · ${state.airMode || 'Standard'}`
        : state.serviceType === 'road'
          ? `Road · ${state.roadMode}`
          : state.serviceType === 'multimodal'
            ? 'Multimodal'
            : '—'
  const route = [state.originCity, state.destCity].filter(Boolean).join(' → ')
  const when =
    state.readyPreset === 'today'
      ? 'Today'
      : state.readyPreset === 'week'
        ? 'This week'
        : state.readyPreset === 'date'
          ? state.readyDate || 'Selected date'
          : state.readyPreset === 'unknown'
            ? 'Not sure yet'
            : '—'

  return {
    clientName: client?.companyName || client?.name || '—',
    direction: state.shipmentType ? state.shipmentType.charAt(0).toUpperCase() + state.shipmentType.slice(1) : '—',
    modeLabel,
    route,
    commodity: state.commodityDescription || '—',
    packaging: `${state.numPackages || '?'} × ${QUICK_PACKAGING.find((p) => p.value === state.packagingType)?.label || state.packagingType}`,
    cargoSize: state.skipCargoSize
      ? 'TBD'
      : state.serviceType === 'sea' && state.seaMode === 'FCL'
        ? `${state.seaContainerCount || '?'}× ${state.seaContainerType}`
        : [state.grossWeightKg && `${state.grossWeightKg} kg`, state.volumeCbm && `${state.volumeCbm} CBM`]
            .filter(Boolean)
            .join(' · ') || '—',
    when,
  }
}
