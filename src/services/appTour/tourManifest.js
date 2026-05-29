/**
 * Role-curated app tour steps. `target` matches `data-tour` on nav or layout nodes.
 * @typedef {{ id: string, title: string, body: string, target?: string, roles: string[] }} TourStep
 */

/** @type {TourStep[]} */
const TOUR_STEPS = [
  {
    id: 'welcome',
    title: 'Welcome',
    body: 'This short tour highlights the main areas for your role. Use Next to continue or Skip to dismiss.',
    roles: ['admin', 'boss', 'sales', 'pricing', 'client_portal'],
  },
  {
    id: 'dashboard',
    title: 'Dashboard',
    body: 'Pipeline overview, KPIs, and quick links to active work.',
    target: 'nav-dashboard',
    roles: ['admin', 'boss', 'sales', 'pricing'],
  },
  {
    id: 'reports',
    title: 'Reports',
    body: 'Management summaries and operational reporting.',
    target: 'nav-reports',
    roles: ['admin', 'boss'],
  },
  {
    id: 'shipments',
    title: 'Shipments',
    body: 'Track shipments and update status for your clients.',
    target: 'nav-shipments',
    roles: ['admin', 'boss'],
  },
  {
    id: 'clients',
    title: 'Clients',
    body: 'Customer companies, contacts, and linked portal logins.',
    target: 'nav-clients',
    roles: ['admin', 'boss', 'sales'],
  },
  {
    id: 'enquiries',
    title: 'Enquiries',
    body: 'Create and manage freight enquiries through the sales pipeline.',
    target: 'nav-enquiries',
    roles: ['admin', 'boss', 'sales', 'pricing'],
  },
  {
    id: 'quotations',
    title: 'Quotations',
    body: 'Build quotes from priced enquiries and send them to clients.',
    target: 'nav-quotations',
    roles: ['admin', 'boss', 'sales'],
  },
  {
    id: 'invoices',
    title: 'Invoices',
    body: 'Billing, payment status, and invoice documents.',
    target: 'nav-invoices',
    roles: ['admin', 'boss', 'sales'],
  },
  {
    id: 'users',
    title: 'Users',
    body: 'Staff accounts and client portal logins.',
    target: 'nav-users',
    roles: ['admin', 'boss'],
  },
  {
    id: 'email-templates',
    title: 'Email templates',
    body: 'Templates for client and internal email from the CRM.',
    target: 'nav-email-templates',
    roles: ['admin', 'boss'],
  },
  {
    id: 'settings',
    title: 'Settings',
    body: 'Appearance, branding, integrations, languages, and app tour.',
    target: 'nav-settings',
    roles: ['admin', 'boss'],
  },
  {
    id: 'help',
    title: 'Help',
    body: 'Role-based user guides. You can restart this tour from Help anytime.',
    target: 'nav-help',
    roles: ['admin', 'boss', 'sales', 'pricing'],
  },
  {
    id: 'portal-enquiries',
    title: 'Your enquiries',
    body: 'View enquiry status and details for your company (read-only).',
    target: 'portal-nav-enquiries',
    roles: ['client_portal'],
  },
  {
    id: 'portal-quotations',
    title: 'Quotations',
    body: 'Quotations shared with your company.',
    target: 'portal-nav-quotations',
    roles: ['client_portal'],
  },
  {
    id: 'portal-invoices',
    title: 'Invoices',
    body: 'Invoices and payment status for your account.',
    target: 'portal-nav-invoices',
    roles: ['client_portal'],
  },
  {
    id: 'portal-shipments',
    title: 'Shipments',
    body: 'Shipment tracking shared with you.',
    target: 'portal-nav-shipments',
    roles: ['client_portal'],
  },
  {
    id: 'portal-reports',
    title: 'Reports',
    body: 'Summary reports available to your account.',
    target: 'portal-nav-reports',
    roles: ['client_portal'],
  },
  {
    id: 'portal-help',
    title: 'Help',
    body: 'Client portal sign-in, password policy, and page guide.',
    target: 'portal-nav-help',
    roles: ['client_portal'],
  },
  {
    id: 'done',
    title: 'You are set',
    body: 'Explore at your own pace. Reopen this tour from Help whenever you need a refresher.',
    roles: ['admin', 'boss', 'sales', 'pricing', 'client_portal'],
  },
]

export function getTourStepsForRole(role) {
  const r = role || ''
  return TOUR_STEPS.filter((s) => s.roles.includes(r))
}
