import gettingStarted from '../../../docs/user-manual/00-getting-started.md?raw'
import adminMd from '../../../docs/user-manual/roles/admin.md?raw'
import bossMd from '../../../docs/user-manual/roles/boss.md?raw'
import salesMd from '../../../docs/user-manual/roles/sales.md?raw'
import pricingMd from '../../../docs/user-manual/roles/pricing.md?raw'
import clientPortalMd from '../../../docs/user-manual/roles/client-portal.md?raw'
import settingsMd from '../../../docs/user-manual/shared/settings.md?raw'
import emailMd from '../../../docs/user-manual/shared/email-and-documents.md?raw'

/** @typedef {{ id: string, title: string, roles: string[], markdown: string }} HelpSection */

/** @type {HelpSection[]} */
export const HELP_SECTIONS = [
  { id: 'getting-started', title: 'Getting started', roles: ['admin', 'boss', 'sales', 'pricing', 'client_portal'], markdown: gettingStarted },
  { id: 'admin', title: 'Admin', roles: ['admin'], markdown: adminMd },
  { id: 'boss', title: 'Management (Boss)', roles: ['boss'], markdown: bossMd },
  { id: 'sales', title: 'Sales', roles: ['sales'], markdown: salesMd },
  { id: 'pricing', title: 'Pricing', roles: ['pricing'], markdown: pricingMd },
  { id: 'client-portal', title: 'Client portal', roles: ['client_portal'], markdown: clientPortalMd },
  { id: 'settings', title: 'Settings & branding', roles: ['admin', 'boss', 'sales', 'pricing'], markdown: settingsMd },
  { id: 'email-docs', title: 'Email & documents', roles: ['admin', 'boss', 'sales'], markdown: emailMd },
]

export function sectionsForRole(role, { includeAllRoles = false } = {}) {
  if (!role) return HELP_SECTIONS.filter((s) => s.id === 'getting-started')
  if (role === 'client_portal') {
    return HELP_SECTIONS.filter((s) => s.id === 'client-portal')
  }
  if (includeAllRoles && (role === 'admin' || role === 'boss')) {
    return HELP_SECTIONS
  }
  return HELP_SECTIONS.filter((s) => s.roles.includes(role))
}
