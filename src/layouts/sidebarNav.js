/** Sidebar grouping for the staff app shell (MainLayout). */

/**
 * Sidebar groups, in the order the work happens. Every item still passes its own role,
 * privilege and module check; a group shows only when at least one of its items does.
 */
export const NAV_GROUPS = [
  { id: 'platform', labelKey: 'nav.group.platform', items: ['/platform'] },
  { id: 'home', labelKey: null, items: ['/dashboard'] },
  {
    id: 'sales',
    labelKey: 'nav.group.sales',
    items: ['/automation/inbox', '/enquiries', '/clients', '/quotations', '/invoices'],
  },
  { id: 'capture', labelKey: 'nav.group.leadCapture', items: ['/automation/channels', '/automation/policies', '/ingest'] },
  { id: 'insights', labelKey: 'nav.group.insights', items: ['/reports', '/targets'] },
  { id: 'operations', labelKey: 'nav.group.operations', items: ['/shipments', '/customs', '/compliance'] },
  {
    id: 'admin',
    labelKey: 'nav.group.admin',
    collapsible: true,
    items: [
      '/users',
      '/email-templates',
      '/accounting/settings',
      '/import/upload',
      '/recently-deleted',
      '/audit-logs',
      '/security',
      '/settings',
    ],
  },
]

/** Items shown in the footer next to Logout, not in a group. */
export const NAV_FOOTER = ['/help']

const ADMIN_OPEN_KEY = 'lcm-nav-admin-open'

export function readAdminOpen() {
  try {
    return localStorage.getItem(ADMIN_OPEN_KEY) === '1'
  } catch {
    return false
  }
}

export function writeAdminOpen(open) {
  try {
    localStorage.setItem(ADMIN_OPEN_KEY, open ? '1' : '0')
  } catch {
    /* storage unavailable: the group simply starts closed next time */
  }
}

/** Visible items grouped for the sidebar; empty groups are dropped. */
export function groupNavItems(visibleItems) {
  const byPath = new Map(visibleItems.map((item) => [item.to, item]))
  const groups = NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.map((to) => byPath.get(to)).filter(Boolean),
  })).filter((g) => g.items.length > 0)
  const footer = NAV_FOOTER.map((to) => byPath.get(to)).filter(Boolean)
  return { groups, footer }
}
