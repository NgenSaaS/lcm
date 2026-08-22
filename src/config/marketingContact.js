/**
 * Footer / contact display constants for the marketing site.
 */
export const MARKETING_CONTACT = {
  email: 'hello@ngensaas.shop',
  phone: '',
  address: 'Chennai, India',
  company: 'NgenSaaS',
  legalName: 'NgenSaaS',
}

/** Public marketing brand — apex/www only; tenant CRM keeps Logistics CRM fallback. */
export const MARKETING_BRAND_NAME = 'NgenSaaS'

/** Outcome-led proof until real customer quotes are available. */
export const MARKETING_PROOF = {
  eyebrow: 'Built for freight forwarders',
  quote:
    'One freight sales workspace from enquiry to quote to invoice to client portal — without rebuilding freight fields in a generic CRM or living in spreadsheet versions.',
  quoteAttrib: '',
  chips: [
    { label: 'Multimodal', detail: 'Air · ocean · road' },
    { label: 'Sales pipeline', detail: 'Quote-ready fields' },
    { label: 'Client portal', detail: 'Shipper self-serve' },
    { label: 'Assisted trial', detail: 'Reviewed in 1 business day' },
  ],
}

export const MARKETING_META = {
  title: 'NgenSaaS — Freight sales CRM for forwarders',
  description:
    'Enquiry to quote to invoice to client portal in one workspace. Request a guided demo — we provision your trial when approved, usually within one business day.',
  ogImage: '/images/brand/banner-header.png',
  tagline: 'A Custom Built Logistics Specific Multitenant CRM',
}
