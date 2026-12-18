/**
 * Marketing images — atmospheric photography + curated product captures.
 * Product shots: npm run marketing:capture && npm run marketing:optimize-images
 * See docs/marketing-screenshot-runbook.md
 */

/** @typedef {{ id: string, label: string, src: string, src2x?: string, fallback?: string, width: number, height: number, alt: string }} MarketingShot */

const SHOT_W = 1440
const SHOT_H = 900

/** Full-bleed hero — atmosphere, not app chrome (product preview sits beside copy). */
export const MARKETING_HERO = {
  src: '/images/marketing/hero-ops.jpg',
  alt: 'Warehouse freight operations — NgenSaaS logistics CRM backdrop',
  attribution: 'Pexels — warehouse logistics',
  width: 1920,
  height: 1080,
}

/** Workflow cards — atmospheric mode photography (not CRM screenshots). */
export const MARKETING_SERVICE_IMAGES = [
  {
    mode: 'air',
    label: 'Air freight operations',
    src: '/images/marketing/svc-air.jpg',
    alt: 'Air freight operations',
  },
  {
    mode: 'ocean',
    label: 'Ocean containers at terminal',
    src: '/images/marketing/svc-ocean.jpg',
    alt: 'Ocean containers at terminal',
  },
  {
    mode: 'pipeline',
    label: 'Freight sales pipeline workspace',
    src: '/images/marketing/svc-pipeline.jpg',
    alt: 'Freight sales pipeline workspace',
  },
  {
    mode: 'road',
    label: 'Road transport trucks',
    src: '/images/marketing/svc-road.jpg',
    alt: 'Road transport trucks',
  },
]

/** @deprecated Prefer MARKETING_SERVICE_IMAGES */
export const MARKETING_BANNER_IMAGES = MARKETING_SERVICE_IMAGES

/**
 * Hero product tabs — staff pipeline screens with seeded demo rows.
 * Portal omitted until a real portal capture exists.
 */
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
    alt: 'NgenSaaS quotations list — sent and accepted freight quotes',
  },
  {
    id: 'invoices',
    label: 'Invoices',
    src: '/images/marketing/product/invoices.webp',
    src2x: '/images/marketing/product/invoices@2x.webp',
    fallback: '/images/marketing/product/invoices.png',
    width: SHOT_W,
    height: SHOT_H,
    alt: 'NgenSaaS invoices list — billed freight jobs',
  },
  {
    id: 'clients',
    label: 'Clients',
    src: '/images/marketing/product/clients.webp',
    src2x: '/images/marketing/product/clients@2x.webp',
    fallback: '/images/marketing/product/clients.png',
    width: SHOT_W,
    height: SHOT_H,
    alt: 'NgenSaaS client directory',
  },
])

/** Workspace carousel — data-rich staff screens only (no empty tables). */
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
])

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
