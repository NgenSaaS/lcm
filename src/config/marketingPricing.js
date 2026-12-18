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
    name: 'Enterprise',
    audience: '51–100+ seat forwarders',
    seats: 100,
    fromPriceInr: 7999,
    featured: false,
    features: [
      'Everything in Growth',
      'API access',
      'SSO options',
      '100 team seats included',
    ],
  },
]

/** Format INR list price for marketing cards. */
export function formatMarketingPriceInr(amount) {
  const n = Number(amount)
  if (!Number.isFinite(n)) return ''
  return `₹${n.toLocaleString('en-IN')}`
}

/**
 * Feature comparison matrix for pricing table (plan id → included or seat count label).
 * @type {{ label: string, starter: boolean | string, growth: boolean | string, business: boolean | string }[]}
 */
export const MARKETING_PRICING_MATRIX = [
  {
    label: 'Enquiry → quote → invoice pipeline',
    starter: true,
    growth: true,
    business: true,
  },
  { label: 'Client portal', starter: true, growth: true, business: true },
  { label: 'Branding', starter: true, growth: true, business: true },
  { label: 'Bulk import', starter: true, growth: true, business: true },
  { label: 'Audit log', starter: true, growth: true, business: true },
  { label: 'Reports & dashboards', starter: false, growth: true, business: true },
  { label: 'Priority onboarding', starter: false, growth: true, business: true },
  { label: 'API access', starter: false, growth: false, business: true },
  { label: 'SSO options', starter: false, growth: false, business: true },
  {
    label: 'Team seats included',
    starter: '5',
    growth: '20',
    business: '100',
  },
]
