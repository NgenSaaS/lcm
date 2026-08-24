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

/** Outcome-led proof until named customer quotes are approved. */
export const MARKETING_PROOF = {
  eyebrow: 'Built for freight forwarders',
  quote:
    'Stop chasing spreadsheets. With a shared pipeline and built-in audit log, everyone sees real-time quote status — without the last Excel–email hassle.',
  quoteAttrib: 'Sales manager · mid-size ocean & air forwarder (anonymized)',
  chips: [
    { label: 'Multimodal', detail: 'Air · ocean · road' },
    { label: 'Sales pipeline', detail: 'Quote-ready fields' },
    { label: 'Client portal', detail: 'Shipper self-serve' },
    { label: 'Assisted trial', detail: 'Reviewed in 1 business day' },
  ],
}

/** Approved named testimonials — fill when customer quotes are cleared for publication. */
export const MARKETING_TESTIMONIALS = []

/** Client logo strip — fill when logo assets and usage rights are approved. */
export const MARKETING_CLIENT_LOGOS = []

export const MARKETING_META = {
  title: 'NgenSaaS — Logistics CRM for Freight Forwarders',
  description:
    'Freight sales CRM for 5–50 seat forwarders — enquiries, quotes, invoices, and a client portal in one workspace. Schedule a free demo today.',
  ogImage: '/images/marketing/og-share.png',
  tagline: 'Freight sales workspace — enquiry to invoice to client portal.',
}

