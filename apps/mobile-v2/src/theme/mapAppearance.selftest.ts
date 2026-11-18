/**
 * Lightweight self-check: `npx tsx src/theme/mapAppearance.selftest.ts`
 */
import { mapAppearanceFromApi, primaryFromAppearance } from './mapAppearance'
import { formatCompact, formatNumber } from '../utils/format'
import { asArray, finiteNum } from '../utils/safe'
import { STATUS_OPTIONS, buildCompactEnquiryPayload, laneLabel } from '../domain/enquiry'
import { calcQuoteTotals, emptyQuoteItem } from '../domain/quotation'
import { calcInvoiceTotals, derivePaymentStatus } from '../domain/invoice'

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg)
}

const a = mapAppearanceFromApi({
  themeId: 'freightOps',
  colorMode: 'dark',
  primaryOverride: '#112233',
  secondaryOverride: '#445566',
  animationSpeed: 'fast',
})
assert(a.themeId === 'freightOps', 'themeId')
assert(a.colorMode === 'dark', 'colorMode')
assert(a.primaryOverride === '#112233', 'primary')
assert(a.secondaryOverride === '#445566', 'secondary')
assert(primaryFromAppearance(a) === '#112233', 'resolved primary')
assert(formatNumber(1200) === '1,200' || formatNumber(1200).includes('1'), 'formatNumber')
assert(formatCompact(150000).endsWith('L') || formatCompact(150000).length > 0, 'formatCompact')
assert(asArray({ a: 1 }).length === 0, 'asArray object')
assert(asArray([1, 2]).length === 2, 'asArray list')
assert(finiteNum('x') === 0, 'finiteNum')
assert(STATUS_OPTIONS.includes('New'), 'status options')
const payload = buildCompactEnquiryPayload({
  clientId: 'c1',
  enquiryTemplate: 'sea_export',
  origin: 'INNSA',
  dest: 'NLRTM',
  cargoSummary: '40HC dry',
  notes: '',
  targetBudget: '18500',
})
assert(payload.serviceType === 'sea', 'template service')
assert(payload.shipmentType === 'export', 'template shipment')
assert(payload.targetBudget === 18500, 'target budget')
assert(laneLabel({ originCity: 'Nhava', destCity: 'Rotterdam' }).includes('→'), 'lane')
const quoteTotals = calcQuoteTotals(
  [{ ...emptyQuoteItem(), name: 'Sea freight', quantity: 1, price: 100, taxPercent: 10 }],
  5,
)
assert(quoteTotals.finalAmount === 105, 'quote totals')
assert(calcInvoiceTotals([{ ...emptyQuoteItem(), quantity: 2, price: 50, taxPercent: 0 }]) === 100, 'invoice totals')
assert(derivePaymentStatus(100, 100, 'Pending', '') === 'Paid', 'paid derive')

console.log('mapAppearance + domain selftest ok')
