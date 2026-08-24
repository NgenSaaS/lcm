/**
 * Apex marketing resource documents — shared by landing cards, web pages, and PDF paths.
 */

export const MARKETING_RESOURCES = [
  {
    slug: 'brochure',
    title: 'Product Brochure',
    subtitle: 'Freight sales CRM for forwarders',
    icon: 'file-lines',
    accent: 'primary',
    abstract:
      'Positioning, core capabilities, enquiry-to-invoice workflow, and module snapshot for commercial conversations.',
    pdfHref: '/resources/lcm-product-brochure.pdf',
    sections: [
      {
        heading: 'Positioning',
        body: [
          'NgenSaaS is a freight sales workspace built for forwarders who need speed — not another ERP or warehouse suite.',
          'It connects enquiry intake, multimodal quoting, invoicing, and a client portal in one tenant-isolated SaaS product.',
        ],
      },
      {
        heading: 'Capabilities at a glance',
        bullets: [
          'Enquiry pipeline with freight-native fields and modes',
          'Quotation lines, client response links, and status tracking',
          'Invoice generation aligned to the sales desk',
          'Client portal for shipper self-serve visibility',
          'Role-aware staff access and optional module entitlements',
        ],
      },
      {
        heading: 'Workflow snapshot',
        body: [
          'Enquiry → Quote → Invoice → Portal. Each stage stays in the same workspace so sales, operations liaisons, and customers share one source of truth.',
        ],
        bullets: [
          'Capture RFP context and multimodal routing details early',
          'Issue quotes without rebuilding freight objects in a generic CRM',
          'Hand off commercial documents with an audit-friendly trail',
        ],
      },
      {
        heading: 'Who it is for',
        body: [
          'Forwarding desks, sales managers, and growing logistics SMEs that outgrew spreadsheets and need a purpose-built pipeline — without starting on a customs/WMS platform.',
        ],
      },
      {
        heading: 'How to engage',
        body: [
          'Request a guided demo from the marketing site. Trials are provisioned after human review — not open self-serve signup — so sandboxes stay intentional.',
        ],
      },
    ],
  },
  {
    slug: 'use-cases',
    title: 'Market Use Cases',
    subtitle: 'How forwarders win with a freight sales CRM',
    icon: 'diagram-project',
    accent: 'danger',
    abstract:
      'Role and vertical scenarios with before/after outcomes — from desk quoting speed to portal visibility for shippers.',
    pdfHref: '/resources/lcm-market-use-cases.pdf',
    sections: [
      {
        heading: 'Sales desk: stop rebuilding freight in generic tools',
        body: [
          'Before: reps clone Excel workbooks, lose attachments, and rebuild modes/lanes as custom CRM objects.',
          'After: native enquiry and quote structures keep multimodal context on every deal, with shared pipeline status.',
        ],
      },
      {
        heading: 'Branch / multi-desk forwarding',
        body: [
          'Before: each branch emails “final” quotes with conflicting versions.',
          'After: one tenant workspace with role-aware access; managers see pipeline health without chasing inboxes.',
        ],
      },
      {
        heading: 'Shipper visibility without email archaeology',
        body: [
          'Before: customers ping sales for status and PDFs buried in threads.',
          'After: client portal surfaces the right commercial documents for portal users while staff retain control.',
        ],
      },
      {
        heading: 'Growth-stage SME replacing spreadsheets',
        bullets: [
          'Reduce version chaos on quotations and invoices',
          'Onboard new reps against a consistent desk process',
          'Keep auditability as volume rises — without jumping to full ERP',
        ],
      },
      {
        heading: 'Implementation patterns that work',
        body: [
          'Start with enquiry + quote + invoice, then enable portal and reporting modules when the desk is ready. Assisted onboarding with optional RFP upload keeps commercial context in the trial conversation.',
        ],
      },
    ],
  },
  {
    slug: 'security',
    title: 'Security Standards',
    subtitle: 'Isolation, sessions, and operational controls',
    icon: 'shield-halved',
    accent: 'primary',
    abstract:
      'Honest security posture for multi-tenant freight SaaS — tenant isolation, auth/session model, data handling, and hardening controls.',
    pdfHref: '/resources/lcm-security-standards.pdf',
    sections: [
      {
        heading: 'Tenant isolation',
        body: [
          'Each forwarder operates in a separate workspace. Staff APIs resolve the active tenant so enquiries, quotes, invoices, and related records stay inside that company boundary.',
        ],
      },
      {
        heading: 'Authentication & sessions',
        body: [
          'Cookie and JWT session patterns with MFA support and idle timeout. Platform operators and tenant staff follow separate privilege paths; client-portal users see only portal-scoped surfaces.',
        ],
      },
      {
        heading: 'Application hardening',
        bullets: [
          'CSRF protection on state-changing requests',
          'Request rate limits and security headers',
          'CORS allowlist on the API',
          'Controlled demo provisioning — no unlimited open registration',
        ],
      },
      {
        heading: 'Data handling',
        body: [
          'Demo and contact submissions are reviewed manually. Do not send passwords, API keys, or secrets via public forms. Production workspaces store operational CRM data scoped to the tenant.',
        ],
      },
      {
        heading: 'What we claim — and what we do not',
        body: [
          'We describe engineering controls we operate as multi-tenant SaaS. We do not claim third-party certifications we have not completed. Ask during the demo for the current compliance roadmap.',
        ],
      },
    ],
  },
  {
    slug: 'freight-cost-optimization',
    title: 'Freight Cost Optimization Guide',
    subtitle: 'Reduce sales-process waste and protect margin',
    icon: 'chart-line',
    accent: 'danger',
    abstract:
      'Practical levers for lowering quote cycle time, cutting rework, and framing ROI without vanity metrics.',
    pdfHref: '/resources/lcm-cost-optimization.pdf',
    sections: [
      {
        heading: 'Where freight desks lose money quietly',
        bullets: [
          'Rework from conflicting spreadsheet versions',
          'Slow quote turnaround when freight fields live outside the CRM',
          'Status chasing between sales, ops, and customers',
          'Training cost every time tools are improvised per rep',
        ],
      },
      {
        heading: 'Efficiency levers in NgenSaaS',
        body: [
          'A single enquiry-to-invoice path reduces handoff friction. Shared status and portal visibility cut inbound “where is my quote?” volume. Role-aware modules keep licenses aligned to who actually needs each surface.',
        ],
      },
      {
        heading: 'Adoption tips that protect ROI',
        bullets: [
          'Pilot one desk with real lanes before company-wide rollout',
          'Standardize quote line conventions early',
          'Enable the client portal once internal hygiene is stable',
          'Use the trial countdown as a decision window — not an open-ended sandbox',
        ],
      },
      {
        heading: 'Cost conservation framing for stakeholders',
        body: [
          'Measure cycle time from enquiry to sent quote, percentage of quotes issued without spreadsheet fallback, and reduction in status emails. Commercial pricing is confirmed in the demo conversation against seat tiers and entitlements.',
        ],
      },
    ],
  },
]

export function getMarketingResource(slug) {
  return MARKETING_RESOURCES.find((r) => r.slug === slug) || null
}
