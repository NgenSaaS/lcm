/**
 * Apex marketing seat tiers — provisional list prices (INR / seat / month).
 */

export const MARKETING_PRICING_NOTE = 'list price · per seat / month · commercial terms confirmed on demo'

export const MARKETING_PLANS = [
  {
    id: 'starter',
    name: 'Starter',
    seats: 5,
    fromPriceInr: 2499,
    featured: false,
    features: [
      'Enquiry → quote → invoice pipeline',
      'Client portal',
      'Branding',
      'Bulk import',
      'Audit log',
      '5 team seats',
    ],
  },
  {
    id: 'growth',
    name: 'Growth',
    seats: 20,
    fromPriceInr: 4999,
    featured: true,
    features: [
      'Everything in Starter',
      'Reports & dashboards',
      'Priority onboarding',
      '20 team seats',
    ],
  },
  {
    id: 'business',
    name: 'Business',
    seats: 100,
    fromPriceInr: 7999,
    featured: false,
    features: [
      'Everything in Growth',
      'API access',
      'SSO options',
      '100 team seats',
    ],
  },
]

/** Format INR list price for marketing cards. */
export function formatMarketingPriceInr(amount) {
  const n = Number(amount)
  if (!Number.isFinite(n)) return ''
  return `₹${n.toLocaleString('en-IN')}`
}
