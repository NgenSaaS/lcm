/**
 * Marketing images — real app captures under /public/images/marketing.
 * Regenerate: npm run marketing:capture && npm run marketing:optimize-images
 * See docs/marketing-screenshot-runbook.md
 */

/** @typedef {{ id: string, label: string, src: string, src2x?: string, fallback?: string, width: number, height: number, alt: string }} MarketingShot */

/** @typedef {{ id: string, label: string, src: string, alt: string }} MarketingFeatureImage */

const SHOT_W = 1440
const SHOT_H = 900

export const MARKETING_HERO = {
  src: '/images/marketing/hero-app.webp',
  src2x: '/images/marketing/hero-app@2x.webp',
  fallback: '/images/marketing/hero-app.png',
  width: SHOT_W,
  height: SHOT_H,
  alt: 'NgenSaaS freight sales workspace — enquiries and quotes',
}

/** Hero product tabs (subset — enquiries, quotations, portal). */
export const MARKETING_PRODUCT_SHOTS = /** @type {MarketingShot[]} */ ([
  {
    id: 'enquiries',
    label: 'Enquiries',
    src: '/images/marketing/product/enquiries.webp',
    src2x: '/images/marketing/product/enquiries@2x.webp',
    fallback: '/images/marketing/product/enquiries.png',
    width: SHOT_W,
    height: SHOT_H,
    alt: 'NgenSaaS enquiries list — freight sales pipeline',
  },
  {
    id: 'quotations',
    label: 'Quotations',
    src: '/images/marketing/product/quotations.webp',
    src2x: '/images/marketing/product/quotations@2x.webp',
    fallback: '/images/marketing/product/quotations.png',
    width: SHOT_W,
    height: SHOT_H,
    alt: 'NgenSaaS quotations list — commercial quotes for forwarders',
  },
  {
    id: 'portal',
    label: 'Portal',
    src: '/images/marketing/product/portal.webp',
    src2x: '/images/marketing/product/portal@2x.webp',
    fallback: '/images/marketing/product/portal.png',
    width: SHOT_W,
    height: SHOT_H,
    alt: 'NgenSaaS client portal — shipper self-serve quotes and status',
  },
])

/** Workspace carousel — five app screens. */
export const MARKETING_STAGE_SHOTS = /** @type {MarketingShot[]} */ ([
  {
    id: 'enquiries',
    label: 'Enquiries',
    src: '/images/marketing/product/enquiries.webp',
    src2x: '/images/marketing/product/enquiries@2x.webp',
    fallback: '/images/marketing/product/enquiries.png',
    width: SHOT_W,
    height: SHOT_H,
    alt: 'Enquiries workspace',
  },
  {
    id: 'quotations',
    label: 'Quotations',
    src: '/images/marketing/product/quotations.webp',
    src2x: '/images/marketing/product/quotations@2x.webp',
    fallback: '/images/marketing/product/quotations.png',
    width: SHOT_W,
    height: SHOT_H,
    alt: 'Quotations workspace',
  },
  {
    id: 'invoices',
    label: 'Invoices',
    src: '/images/marketing/product/invoices.webp',
    src2x: '/images/marketing/product/invoices@2x.webp',
    fallback: '/images/marketing/product/invoices.png',
    width: SHOT_W,
    height: SHOT_H,
    alt: 'Invoices workspace',
  },
  {
    id: 'clients',
    label: 'Clients',
    src: '/images/marketing/product/clients.webp',
    src2x: '/images/marketing/product/clients@2x.webp',
    fallback: '/images/marketing/product/clients.png',
    width: SHOT_W,
    height: SHOT_H,
    alt: 'Clients workspace',
  },
  {
    id: 'portal',
    label: 'Portal',
    src: '/images/marketing/product/portal.webp',
    src2x: '/images/marketing/product/portal@2x.webp',
    fallback: '/images/marketing/product/portal.png',
    width: SHOT_W,
    height: SHOT_H,
    alt: 'Client portal workspace',
  },
])

/** Workflow cards — real app crops (replaces stock air/ocean/road photos). */
export const MARKETING_FEATURE_IMAGES = /** @type {MarketingFeatureImage[]} */ ([
  {
    id: 'capture-rfq',
    label: 'Enquiry capture',
    src: '/images/marketing/features/capture-rfq.webp',
    alt: 'NgenSaaS enquiry list — freight-native RFQ capture',
  },
  {
    id: 'price-quote',
    label: 'Quotation desk',
    src: '/images/marketing/features/price-quote.webp',
    alt: 'NgenSaaS quotations — pricing and quote lines',
  },
  {
    id: 'invoice-collect',
    label: 'Invoices',
    src: '/images/marketing/features/invoice-collect.webp',
    alt: 'NgenSaaS invoices — commercial documents in one desk',
  },
  {
    id: 'shipper-portal',
    label: 'Client portal',
    src: '/images/marketing/features/shipper-portal.webp',
    alt: 'NgenSaaS shipper portal — self-serve status and quotes',
  },
])

/** @deprecated Use MARKETING_FEATURE_IMAGES — kept for legacy imports */
export const MARKETING_SERVICE_IMAGES = MARKETING_FEATURE_IMAGES

/** @deprecated Prefer MARKETING_FEATURE_IMAGES */
export const MARKETING_BANNER_IMAGES = MARKETING_FEATURE_IMAGES

export const MARKETING_ABOUT_IMAGE = {
  src: '/images/marketing/product/enquiries.webp',
  src2x: '/images/marketing/product/enquiries@2x.webp',
  fallback: '/images/marketing/product/enquiries.png',
  width: SHOT_W,
  height: SHOT_H,
  alt: 'NgenSaaS workspace preview',
}

export const MARKETING_SECURITY_IMAGE = {
  src: '/images/marketing/security-datacenter.jpg',
  alt: 'Secure infrastructure',
  attribution: 'Pexels',
}

export const MARKETING_TECH_IMAGE = {
  src: '/images/marketing/tech-network.jpg',
  alt: 'Connected systems',
  attribution: 'Pexels',
}

export const MARKETING_CONTACT_IMAGE = {
  src: '/images/marketing/contact-office.jpg',
  alt: 'Modern office workspace',
  attribution: 'Pexels',
}
