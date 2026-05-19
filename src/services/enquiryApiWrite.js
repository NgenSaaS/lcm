/**
 * Map a store/bootstrap enquiry record to the strict PUT/POST body (`EnquiryWrite`).
 * Strips read-only aliases (notes, description, expectedValue, timestamps) that the API rejects.
 */

const ENQUIRY_WRITE_KEYS = new Set([
  'id',
  'enquiryId',
  'inquiryDate',
  'enquiryTemplate',
  'serviceType',
  'shipmentType',
  'modeType',
  'incoterms',
  'priority',
  'status',
  'source',
  'salesChannel',
  'clientId',
  'customerCompanyName',
  'contactPerson',
  'contactEmail',
  'contactPhone',
  'gstTaxId',
  'customerType',
  'originCountry',
  'originState',
  'originCity',
  'originPortCode',
  'pickupAddress',
  'pickupType',
  'destCountry',
  'destState',
  'destCity',
  'destPortCode',
  'deliveryAddress',
  'deliveryType',
  'commodityDescription',
  'hsCode',
  'cargoCategory',
  'packagingType',
  'numPackages',
  'dimLengthCm',
  'dimWidthCm',
  'dimHeightCm',
  'grossWeightKg',
  'grossWeightTons',
  'netWeightKg',
  'weightPerPackageKg',
  'volumeCbm',
  'dimensionsDescription',
  'cargoReadiness',
  'enquiryRemarks',
  'requiredSchedule',
  'dangerousGoods',
  'unNumber',
  'imoClass',
  'tempControlRequired',
  'tempRange',
  'insuranceRequired',
  'customsClearanceOrigin',
  'customsClearanceDestination',
  'specialHandling',
  'airChargeableWeightKg',
  'airIataCode',
  'airPreferredAirline',
  'airTransitTimeReq',
  'airAwbType',
  'seaContainerType',
  'seaContainerCount',
  'seaLoadType',
  'seaShippingLinePreference',
  'seaFreeDaysRequired',
  'seaPortCutoffDate',
  'roadVehicleType',
  'roadLoadType',
  'roadRoutePreference',
  'roadTransitDays',
  'roadTollPermitNotes',
  'readyDate',
  'pickupDate',
  'expectedDeliveryDate',
  'deadlineSla',
  'targetBudget',
  'currency',
  'paymentTerms',
  'paymentCollectMode',
  'attachHasInvoice',
  'attachHasPackingList',
  'attachHasMsds',
  'attachOtherNotes',
  'salesPersonAssigned',
  'assignedSalesUserId',
  'branchLocation',
  'internalNotes',
  'followUpDate',
  'enquiryReceivedAt',
  'quoteSentAt',
  'linkedQuotationId',
  'linkedBookingId',
  'linkedShipmentId',
  'linkedInvoiceId',
  'assignedTo',
  'routePolText',
  'routePodText',
  'enquiryValidUntil',
  'declaredValueUsd',
  'cargoLines',
  'lineItems',
  'assignedPricingUserIds',
  'additionalServiceTags',
  'pricingByUser',
])

function cleanCargoLine(cl) {
  return {
    id: cl.id,
    description: cl.description,
    packagingType: cl.packagingType,
    quantity: cl.quantity,
    grossWeightKg: cl.grossWeightKg,
    volumeCbm: cl.volumeCbm,
    dimensionsCm: cl.dimensionsCm,
  }
}

function cleanLineItem(li) {
  return {
    id: li.id,
    description: String(li.description || '').trim() || 'Line',
    quantity: Math.max(1, Number(li.quantity) || 1),
    assignedPricingUserIds: Array.isArray(li.assignedPricingUserIds)
      ? [...new Set(li.assignedPricingUserIds.filter(Boolean))]
      : [],
  }
}

function cleanPricingQuoteRow(r) {
  return {
    id: r.id,
    label: r.label != null ? String(r.label) : undefined,
    amount: Number(r.amount) || 0,
    currency: r.currency != null ? String(r.currency) : undefined,
  }
}

function cleanPricingByUser(pbu) {
  if (!pbu || typeof pbu !== 'object') return {}
  const out = {}
  for (const [userId, byLine] of Object.entries(pbu)) {
    if (!userId || !byLine || typeof byLine !== 'object') continue
    out[userId] = {}
    for (const [lineId, rows] of Object.entries(byLine)) {
      if (!lineId) continue
      out[userId][lineId] = (Array.isArray(rows) ? rows : []).map(cleanPricingQuoteRow)
    }
  }
  return out
}

/**
 * @param {Record<string, unknown>} enquiry
 * @returns {Record<string, unknown>}
 */
export function enquiryToApiWrite(enquiry) {
  const src = { ...enquiry }

  if ((src.internalNotes == null || src.internalNotes === '') && src.notes != null) {
    src.internalNotes = src.notes
  }
  if (!String(src.commodityDescription || '').trim() && src.description) {
    src.commodityDescription = src.description
  }
  if (src.targetBudget == null && src.expectedValue != null) {
    src.targetBudget = src.expectedValue
  }

  const out = {}
  for (const key of ENQUIRY_WRITE_KEYS) {
    if (key === 'cargoLines') {
      out.cargoLines = (src.cargoLines || []).map(cleanCargoLine)
      continue
    }
    if (key === 'lineItems') {
      out.lineItems = (src.lineItems || []).map(cleanLineItem)
      continue
    }
    if (key === 'pricingByUser') {
      out.pricingByUser = cleanPricingByUser(src.pricingByUser)
      continue
    }
    if (key === 'assignedPricingUserIds') {
      out.assignedPricingUserIds = Array.isArray(src.assignedPricingUserIds)
        ? [...new Set(src.assignedPricingUserIds.filter(Boolean))]
        : []
      continue
    }
    if (key === 'additionalServiceTags') {
      out.additionalServiceTags = Array.isArray(src.additionalServiceTags)
        ? src.additionalServiceTags.filter(Boolean)
        : []
      continue
    }
    if (Object.prototype.hasOwnProperty.call(src, key) && src[key] !== undefined) {
      out[key] = src[key]
    }
  }

  return out
}
