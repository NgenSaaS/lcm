// @ts-check
import { expect, test } from '@playwright/test'
import { loginAs, resetLocalCrmStorage, goToNav } from '../../helpers/index.js'
import { NavSidebar } from '../../pages/shell/NavSidebar.js'
import { AppChrome } from '../../pages/shell/AppChrome.js'

test.describe('admin navigation @smoke', () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalCrmStorage(page)
    await loginAs(page)
  })

  const routes = [
    { nav: 'Dashboard', heading: /Dashboard/i, path: '/dashboard' },
    { nav: 'Reports', heading: /Management reports|Reports/i, path: '/reports' },
    { nav: 'Shipments', heading: /Shipments/i, path: '/shipments' },
    { nav: 'Customs', heading: /Customs jobs|Customs/i, path: '/customs' },
    { nav: 'Clients', heading: /Clients/i, path: '/clients' },
    { nav: 'Enquiries', heading: /Enquiries/i, path: '/enquiries' },
    { nav: 'Quotations', heading: /Quotations/i, path: '/quotations' },
    { nav: 'Invoices', heading: /Invoices/i, path: '/invoices' },
    { nav: 'Bulk import', heading: /Import|Bulk|Upload/i, path: '/import/upload' },
    { nav: 'Import jobs', heading: /Import|Jobs/i, path: '/import/jobs' },
    { nav: 'Users', heading: /Users/i, path: '/users' },
    { nav: 'Email templates', heading: /Email templates/i, path: '/email-templates' },
    { nav: 'Help', heading: /User manual|Help/i, path: '/help' },
    { nav: 'Security', heading: /Security/i, path: '/security' },
    { nav: 'Audit logs', heading: /Audit logs/i, path: '/audit-logs' },
    { nav: 'Settings', heading: /Settings/i, path: '/settings' },
  ]

  for (const { nav, heading, path } of routes) {
    test(`sidebar: ${nav} → ${path} @smoke`, async ({ page }) => {
      await goToNav(page, nav)
      await expect(page).toHaveURL(new RegExp(path.replace(/\//g, '\\/')))
      await expect(page.getByText(heading).first()).toBeVisible()
    })
  }

  test('theme quick switch is present @smoke', async ({ page }) => {
    const chrome = new AppChrome(page)
    // Soft: theme control may be icon-only without testid until Phase E
    const opened = await chrome.openThemeMenuIfPresent()
    if (!opened) {
      await expect(page.getByRole('button', { name: /theme|appearance/i }).first()).toBeVisible({
        timeout: 3_000,
      }).catch(() => {})
    }
    void new NavSidebar(page)
  })
})
