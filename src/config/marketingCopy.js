/** Apex marketing copy — single source for hero, CTAs, trial, and ICP. */

export const MARKETING_CTA_PRIMARY = 'Schedule a Free Demo'
export const MARKETING_CTA_SECONDARY = 'See How It Works'
export const MARKETING_CTA_CONTACT_SALES = 'Contact sales for custom pricing'
export const MARKETING_CTA_CONTACT = 'Contact sales'

export const MARKETING_TRIAL_DAYS = 14

export const MARKETING_HERO_COPY = {
  eyebrow: 'The freight sales CRM',
  h1Lead: 'Every enquiry captured.',
  h1Strong: 'Every quote on time.',
  h1: 'Every enquiry captured. Every quote on time.',
  subhead:
    'NgenSaaS reads the rate requests your clients send by e-mail, WhatsApp and SMS, drafts the enquiry for you, and carries it through pricing, quotation and invoice — one workspace for air, ocean and road.',
  icpStrip: 'Freight forwarders · 5–50 seat commercial desks · Air, ocean & road',
  differentiation: 'Sales desk first — not another ERP, customs suite, or WMS.',
}

export const MARKETING_ICP = {
  primary: '5–50 seat freight sales desks',
  enterprise: '51–100+ seat forwarders (Enterprise tier)',
  modes: 'Air, ocean & road',
  notFor:
    'Not for customs-only ops, warehouse/WMS replacement, or full ERP replacement on day one.',
}

/** Optional Calendly or similar — set when ready. */
export const MARKETING_CALENDAR_URL = ''

export const MARKETING_ONBOARDING_STEPS = [
  {
    n: '01',
    t: 'Submit',
    d: 'Tell us about your company and optionally attach an RFP or proposal (PDF/DOCX/XLSX).',
    points: ['Company + contact details', 'Optional RFP upload', 'NDA acknowledgement'],
  },
  {
    n: '02',
    t: 'Review',
    d: 'Our team usually reviews within one business day and provisions a sandbox when it is a fit.',
    points: ['Human review', 'Usually 1 business day', 'Credentials emailed once'],
  },
  {
    n: '03',
    t: 'Trial',
    d: 'You receive a 14-day guided sandbox with a countdown timer in the app header.',
    points: ['14-day guided trial', 'Isolated sandbox tenant', 'Full pipeline chrome'],
  },
  {
    n: '04',
    t: 'Upgrade',
    d: 'When the trial fits your desk, contact sales to confirm commercial terms and go live.',
    points: ['Commercial terms on demo', 'Seat tiers confirmed', 'No self-serve checkout yet'],
  },
]

export const MARKETING_PRICING_FOOTNOTES = [
  'Starting prices are per seat / month, exclusive of applicable taxes (GST).',
  'Minimum seats match each tier (5 / 20 / 100 included). Additional seats are quoted during the demo.',
  'Monthly list pricing shown; annual or committed terms are confirmed on demo.',
  'Guided trial is free for 14 days after approval — no credit card on this marketing site.',
  'Enterprise tier is for larger forwarders (51–100+ seats); core ICP is 5–50 seat commercial desks.',
]

export const MARKETING_EARLY_ACCESS = {
  eyebrow: 'Early access',
  title: 'Pilot forwarders evaluating NgenSaaS',
  body: 'We are onboarding a small set of freight forwarders through guided demos and 14-day sandboxes. Named customer logos and case studies will appear here as pilots complete — we do not publish logos or quotes without permission.',
}

export const MARKETING_OUTCOME_STRIP = [
  { value: '1 desk', label: 'Shared pipeline', hint: 'Sales + pricing aligned' },
  { value: 'Built-in', label: 'Freight-native fields', hint: 'Modes, lanes & quote lines' },
  { value: 'Self-serve', label: 'Client portal', hint: 'Fewer status emails' },
  { value: '1 day', label: 'Demo review', hint: 'Usual response SLA' },
]

export const MARKETING_WHO_FOR = [
  {
    role: 'Sales Manager',
    benefit: 'One pipeline everyone trusts — no more spreadsheet versions or lost email threads.',
  },
  {
    role: 'Freight Sales Executive',
    benefit: 'Capture enquiries with multimodal context and move deals to quote without retyping.',
  },
  {
    role: 'Pricing / Quotation Team',
    benefit: 'Assigned line-item pricing with audit trail — not WhatsApp screenshots.',
  },
  {
    role: 'Branch Manager',
    benefit: 'Desk-wide visibility on quote status and commercial docs across the team.',
  },
  {
    role: 'Business Owner',
    benefit: 'Sales desk in one workspace before you bolt on accounting or customs systems.',
  },
]

export const MARKETING_REPLACE = [
  { before: 'Excel quotation sheets', after: 'Shared enquiry → quote pipeline with audit trail' },
  { before: 'WhatsApp follow-ups', after: 'Company workspace deals that stay when reps leave' },
  { before: 'Email attachment chains', after: 'Invoices and status in one desk' },
  { before: 'Generic CRM custom objects', after: 'Freight-native fields out of the box' },
  { before: 'Disconnected shipper updates', after: 'Client portal for quotes, invoices & status' },
]

export const MARKETING_COMPARISON = {
  columns: ['NgenSaaS', 'Generic CRM', 'Spreadsheet', 'ERP bolt-on'],
  rows: [
    { label: 'Freight-native enquiry fields', values: [true, false, false, 'partial'] },
    { label: 'Quote workflow for forwarders', values: [true, 'custom', false, 'partial'] },
    { label: 'Multimodal (air/ocean/road)', values: [true, 'custom', false, 'partial'] },
    { label: 'Client portal', values: [true, 'add-on', false, 'partial'] },
    { label: 'Audit trail on commercial activity', values: [true, 'varies', false, true] },
    { label: 'Sales-first UX', values: [true, false, true, false] },
    { label: 'Implementation effort', values: ['Days', 'Months', 'Low', 'High'] },
  ],
}

export const MARKETING_INTEGRATIONS = {
  available: ['Bulk CSV import (clients, master data)', 'REST API (Enterprise tier)', 'Branded client portal'],
  planned: ['Accounting exports', 'Customs/TMS connectors (partner-led)'],
  boundaries:
    'NgenSaaS handles commercial sales workflow. It does not replace customs clearance, warehouse management, or full ERP functionality.',
}
