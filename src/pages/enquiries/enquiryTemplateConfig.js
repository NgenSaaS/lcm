/** Excel workbook layouts + road/multimodal commercial templates */

export const ENQUIRY_TEMPLATE_IDS = [
  'sea_export',
  'sea_import',
  'air_export',
  'air_import',
  'road_export',
  'road_import',
  'multimodal_export',
  'multimodal_import',
  'others',
]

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
]

const TEMPLATE_SERVICE_SHIPMENT = {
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

/**
 * @param {string} serviceType
 * @param {string} shipmentType
 * @returns {string}
 */
export function inferEnquiryTemplate(serviceType, shipmentType) {
  const k = `${serviceType}|${shipmentType}`
  const map = {
    'sea|export': 'sea_export',
    'sea|import': 'sea_import',
    'air|export': 'air_export',
    'air|import': 'air_import',
    'road|export': 'road_export',
    'road|import': 'road_import',
    'multimodal|export': 'multimodal_export',
    'multimodal|import': 'multimodal_import',
  }
  return map[k] || 'others'
}

/**
 * @param {string} templateId
 */
export function getServiceShipmentForTemplate(templateId) {
  return TEMPLATE_SERVICE_SHIPMENT[templateId] || TEMPLATE_SERVICE_SHIPMENT.others
}

/**
 * @param {string} templateId
 */
export function getTemplateUi(templateId) {
  const isSea = templateId === 'sea_export' || templateId === 'sea_import'
  const isAir = templateId === 'air_export' || templateId === 'air_import'
  const isRoad = templateId === 'road_export' || templateId === 'road_import'
  const isMulti = templateId === 'multimodal_export' || templateId === 'multimodal_import'
  const polPod = isSea
    ? {
        originPortLabel: 'Loading port (POL)',
        destPortLabel: 'Discharge port (POD)',
      }
    : isAir
      ? {
          originPortLabel: 'Origin airport code',
          destPortLabel: 'Destination airport code',
        }
      : isRoad
        ? {
            originPortLabel: 'Origin hub / gate code',
            destPortLabel: 'Destination hub / gate code',
          }
        : {
            originPortLabel: 'Origin port / airport / hub',
            destPortLabel: 'Destination port / airport / hub',
          }

  return {
    ...polPod,
    /** Incoterms row placed before service/shipment (Excel import & air sheets). */
    incotermsFirst:
      templateId === 'sea_import' ||
      templateId === 'air_export' ||
      templateId === 'air_import' ||
      templateId === 'road_import' ||
      templateId === 'multimodal_import' ||
      templateId === 'others',
    showGrossWeightTons: isSea || isMulti || templateId === 'others',
    showDimensionsText: true,
    showCargoReadinessText: true,
    showRequiredSchedule: templateId === 'sea_import' || templateId === 'road_import',
    showAirImportExtras: templateId === 'air_import',
    showOthersWorkflow: templateId === 'others',
    numPackagesLabel: templateId === 'air_import' ? 'No. of packages' : 'Number of packages',
    /** Prefer container count label for sea templates (Excel “volume in nos”). */
    volumeNosAsContainerCount: isSea,
    targetBudgetLabel: 'Indication / target budget',
    cutOffEtaLabel: 'Cut-off ETA',
    commodityLabel: 'Commodity',
    enquiryRefLabel: 'Enquiry reference',
    enquiryDateLabel: 'Enquiry date',
    modeTypeHint: isSea
      ? 'FCL = full container · LCL = shared container · Break-bulk = loose cargo'
      : isAir
        ? 'Standard, Express or Charter'
        : isRoad
          ? 'FTL = full truck · LTL = part load'
          : 'One combined quote across sea, air and road',
  }
}

export const SALES_CHANNEL_OPTIONS = [
  { value: '', label: '—' },
  { value: 'sales', label: 'Sales' },
  { value: 'corporate', label: 'Corporate' },
]
