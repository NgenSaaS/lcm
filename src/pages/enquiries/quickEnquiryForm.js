import { inferEnquiryTemplate } from './enquiryTemplateConfig'
import { buildEnquiryPayload, emptyCargoLine, emptyEnquiry } from './enquiryShared'

/** Field names shown in the error summary of the quick enquiry form. */
export const QUICK_FORM_LABELS = {
  clientId: 'Customer',
  origin: 'From',
  destination: 'To',
  serviceType: 'Mode',
  shipmentType: 'Direction',
  commodity: 'What are they shipping?',
}

export function emptyQuickForm() {
  return {
    clientId: '',
    originCity: '',
    destCity: '',
    serviceType: '',
    shipmentType: '',
    commodity: '',
    readyDate: '',
  }
}

/** Same rules as the full form (client + cargo) plus the route and mode a quote needs. */
export function validateQuickForm(f) {
  const e = {}
  if (!f.clientId) e.clientId = 'Choose a customer'
  if (!String(f.originCity || '').trim()) e.origin = 'Enter where the cargo starts'
  if (!String(f.destCity || '').trim()) e.destination = 'Enter where the cargo is going'
  if (!f.serviceType) e.serviceType = 'Choose sea, air or road'
  if (!f.shipmentType) e.shipmentType = 'Choose import, export or domestic'
  if (!String(f.commodity || '').trim()) e.commodity = 'Describe the cargo'
  return e
}

const DEFAULT_MODE = { sea: 'FCL', air: 'Standard', road: 'FTL' }

/**
 * Builds the same payload the full form sends, so the enquiry is identical to one
 * created there with only these fields filled in.
 */
export function buildQuickFormPayload(f, clients = []) {
  const client = clients.find((c) => c.id === f.clientId)
  const commodity = String(f.commodity || '').trim()
  const base = emptyEnquiry()
  return buildEnquiryPayload({
    ...base,
    enquiryTemplate: inferEnquiryTemplate(f.serviceType, f.shipmentType),
    serviceType: f.serviceType,
    shipmentType: f.shipmentType,
    modeType: DEFAULT_MODE[f.serviceType] || '',
    seaLoadType: f.serviceType === 'sea' ? 'FCL' : base.seaLoadType,
    status: 'New',
    source: 'quick_bot',
    clientId: f.clientId,
    customerCompanyName: client?.companyName || client?.clientName || client?.name || '',
    contactPerson: client?.contactPerson || '',
    contactEmail: client?.email || client?.contactPersonEmail || '',
    contactPhone: client?.phone || '',
    gstTaxId: client?.gstTaxId || '',
    originCity: String(f.originCity || '').trim(),
    destCity: String(f.destCity || '').trim(),
    commodityDescription: commodity,
    readyDate: f.readyDate || '',
    cargoReadiness: f.readyDate ? `Ready ${f.readyDate}` : '',
    cargoLines: [{ ...emptyCargoLine(), description: commodity }],
    // Pricing lines are derived from cargo lines by buildEnquiryPayload (one per line).
    lineItems: [],
    pricingByUser: {},
  })
}
