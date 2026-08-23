/**
 * Marketing landing photography — local JPEGs under /public/images/marketing.
 * Sources: Pexels (free license). Do not hotlink at runtime.
 */
export const MARKETING_HERO = {
  src: '/images/marketing/hero-ops.jpg',
  alt: 'Warehouse freight operations — NgenSaaS logistics CRM backdrop',
  attribution: 'Pexels — warehouse logistics',
}

export const MARKETING_SERVICE_IMAGES = [
  {
    mode: 'air',
    label: 'Air freight operations',
    src: '/images/marketing/svc-air.jpg',
  },
  {
    mode: 'ocean',
    label: 'Ocean containers at terminal',
    src: '/images/marketing/svc-ocean.jpg',
  },
  {
    mode: 'road',
    label: 'Road transport trucks',
    src: '/images/marketing/svc-road.jpg',
  },
  {
    mode: 'pipeline',
    label: 'Freight sales pipeline workspace',
    src: '/images/marketing/svc-pipeline.jpg',
  },
]

/** @deprecated Prefer MARKETING_SERVICE_IMAGES — kept for older imports */
export const MARKETING_BANNER_IMAGES = MARKETING_SERVICE_IMAGES

export const MARKETING_ABOUT_IMAGE = {
  src: '/images/marketing/about-workspace.jpg',
  alt: 'Operations team collaborating',
  attribution: 'Pexels',
}

/** Product UI captures for the workspace stage (replace with live tenant screenshots as available). */
export const MARKETING_PRODUCT_SHOTS = [
  {
    id: 'enquiries',
    label: 'Enquiries',
    src: '/images/marketing/product/enquiries.svg',
    alt: 'Enquiry pipeline preview',
  },
  {
    id: 'quotations',
    label: 'Quotations',
    src: '/images/marketing/product/quotations.svg',
    alt: 'Quotation list preview',
  },
  {
    id: 'portal',
    label: 'Portal',
    src: '/images/marketing/product/portal.svg',
    alt: 'Client portal preview',
  },
]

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
