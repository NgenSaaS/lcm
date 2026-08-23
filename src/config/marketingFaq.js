import { MARKETING_BRAND_NAME } from './marketingContact'

/** Shared FAQ copy — landing accordion + FAQPage JSON-LD. */
export const MARKETING_FAQS = [
  {
    q: 'How long is a guided trial?',
    a: 'When we approve a demo request we provision a sandbox tenant with a countdown timer in the app header. Exact duration is confirmed when your trial is approved — it is not an unlimited open registration.',
  },
  {
    q: 'How fast do you review demo requests?',
    a: 'Usually within one business day. You will receive credentials by email when the sandbox is ready.',
  },
  {
    q: 'Can I upload an RFP with my demo request?',
    a: 'Yes. The request-demo form accepts PDF, DOC, DOCX, or XLSX (up to 10MB). Our team reviews attachments manually before provisioning a trial.',
  },
  {
    q: 'Is my data isolated from other companies?',
    a: `${MARKETING_BRAND_NAME} is multi-tenant: each forwarder works in a separate workspace. Staff APIs resolve the active tenant so enquiries, quotes, and invoices stay within that company.`,
  },
  {
    q: 'Who is this not for?',
    a: 'NgenSaaS is not a full TMS, WMS, or customs filing suite. If you need warehouse jobs, native EDI/customs filing, or enterprise ERP replacement on day one, start elsewhere — or use us as the sales desk and connect partners later.',
  },
  {
    q: 'Are the list prices final?',
    a: 'Seat tiers show provisional From ₹ list prices per seat per month. Commercial terms are confirmed during the demo conversation — we do not run self-serve checkout from this page yet.',
  },
  {
    q: 'How do we get support during a trial?',
    a: 'After your demo is approved and a sandbox is provisioned, our team shares onboarding guidance with your named contacts. Use the Contact form for pre-sales questions — we reply manually.',
  },
]
