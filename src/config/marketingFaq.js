import { MARKETING_BRAND_NAME } from './marketingContact'
import { MARKETING_TRIAL_DAYS } from './marketingCopy'

/** Shared FAQ copy — landing accordion + FAQPage JSON-LD. */
export const MARKETING_FAQS = [
  {
    q: 'How long is a guided trial?',
    a: `When we approve a demo request we provision a sandbox tenant with a ${MARKETING_TRIAL_DAYS}-day guided trial and a countdown timer in the app header. It is not unlimited open registration.`,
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
    a: 'Seat tiers show starting list prices per seat per month, exclusive of GST. Commercial terms, annual billing, and additional seats are confirmed during the demo conversation — we do not run self-serve checkout from this page yet.',
  },
  {
    q: 'How do we get support during a trial?',
    a: 'After your demo is approved and a sandbox is provisioned, our team shares onboarding guidance with your named contacts. Use the Contact form for pre-sales questions — we reply manually.',
  },
  {
    q: 'Can we import existing client or enquiry data?',
    a: 'Starter tier and above include bulk CSV import for clients and master data. Larger migrations are scoped during onboarding — we do not promise automated migration from every legacy system on day one.',
  },
  {
    q: 'What integrations are available?',
    a: 'Bulk import, branded client portal, and REST API access on Enterprise tier. Accounting and customs/TMS connectors are partner-led or on the roadmap — we are honest about what is live vs planned.',
  },
  {
    q: 'Can we export our data?',
    a: 'Commercial workspace data belongs to your company. Export options for operational records are available through the product and can be discussed during onboarding; contact us for specific export needs before you commit.',
  },
  {
    q: 'What happens when the trial ends?',
    a: `The in-app countdown shows remaining trial time. Before the ${MARKETING_TRIAL_DAYS}-day period ends, contact sales to confirm seat tier and commercial terms, or the sandbox may be deactivated according to our trial policy.`,
  },
  {
    q: 'How does NgenSaaS handle security?',
    a: 'Tenant isolation, signed-in sessions with MFA support, rate limits, API allowlisting, and audit logging on eligible tiers. See the Security section on this page and our Privacy Policy for data handling. We do not claim certifications we have not completed.',
  },
]
