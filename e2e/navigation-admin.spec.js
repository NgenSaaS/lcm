// @ts-check
import { expect, test } from '@playwright/test'
import { loginAs, resetLocalCrmStorage, goToNav } from './helpers.js'

test.describe('admin navigation', () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalCrmStorage(page)
    await loginAs(page)
  })

  const routes = [
    { nav: 'Dashboard', heading: /Dashboard/i, path: '/dashboard' },
    { nav: 'Reports', heading: /Management reports|Reports/i, path: '/reports' },
    { nav: 'Shipments', heading: /Shipments/i, path: '/shipments' },
    { nav: 'Clients', heading: /Clients/i, path: '/clients' },
    { nav: 'Enquiries', heading: /Enquiries/i, path: '/enquiries' },
    { nav: 'Quotations', heading: /Quotations/i, path: '/quotations' },
    { nav: 'Invoices', heading: /Invoices/i, path: '/invoices' },
    { nav: 'Users', heading: /Users/i, path: '/users' },
    { nav: 'Email templates', heading: /Email templates/i, path: '/email-templates' },
    { nav: 'Help', heading: /User manual/i, path: '/help' },
    { nav: 'Settings', heading: /Settings/i, path: '/settings' },
  ]

  for (const { nav, heading, path } of routes) {
    test(`sidebar: ${nav} → ${path}`, async ({ page }) => {
      await goToNav(page, nav)
      await expect(page).toHaveURL(new RegExp(`${path.replace('/', '\\/')}`))
      await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible()
    })
  }
})
