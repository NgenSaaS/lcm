// @ts-check
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs, goToNav } from '../../helpers/index.js'
import { tenantSlug } from '../../fixtures/roles.js'
import { ClientsListPage } from '../../pages/crm/ClientsPages.js'
import { EnquiriesListPage } from '../../pages/crm/EnquiriesPages.js'
import { QuotationsListPage } from '../../pages/crm/QuotationsPages.js'
import { InvoicesListPage } from '../../pages/crm/InvoicesPages.js'

const routes = [
  { nav: 'Dashboard', path: '/dashboard', heading: /Dashboard/i },
  { nav: 'Clients', path: '/clients', heading: /Clients/i },
  { nav: 'Enquiries', path: '/enquiries', heading: /Enquiries/i },
  { nav: 'Quotations', path: '/quotations', heading: /Quotations/i },
  { nav: 'Invoices', path: '/invoices', heading: /Invoices/i },
  { nav: 'Users', path: '/users', heading: /Users/i },
  { nav: 'Settings', path: '/settings', heading: /Settings/i },
  { nav: 'Help', path: '/help', heading: /User manual|Help/i },
]

test.describe('nav forms smoke @focus @staging', () => {
  test.beforeEach(async ({ page }) => {
    const mode = String(process.env.E2E_MODE || '').toLowerCase()
    test.skip(mode !== 'api' && mode !== 'staging' && mode !== 'focus', 'Requires E2E_MODE=api|staging')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
    await loginAs(page, { role: 'admin' })
  })

  for (const { nav, path, heading } of routes) {
    test(`nav ${nav} loads @focus @staging`, async ({ page }) => {
      await goToNav(page, nav)
      await expect(page).toHaveURL(new RegExp(path.replace(/\//g, '\\/')))
      await expect(page.getByText(heading).first()).toBeVisible()
      await expect(page.getByText(/Something went wrong|Error boundary/i)).toHaveCount(0)
    })
  }

  test('list export buttons present @focus @staging', async ({ page }) => {
    const clients = new ClientsListPage(page)
    await clients.open()
    await expect(clients.exportButton().first()).toBeVisible({ timeout: 10_000 })

    const enquiries = new EnquiriesListPage(page)
    await enquiries.open()
    await expect(
      page.getByTestId('list-export').or(page.getByRole('button', { name: 'Export', exact: true })).first(),
    ).toBeVisible({ timeout: 10_000 })

    const quotations = new QuotationsListPage(page)
    await quotations.open()
    await expect(
      page.getByTestId('list-export').or(page.getByRole('button', { name: 'Export', exact: true })).first(),
    ).toBeVisible({ timeout: 10_000 })

    const invoices = new InvoicesListPage(page)
    await invoices.open()
    await expect(
      page.getByTestId('list-export').or(page.getByRole('button', { name: 'Export', exact: true })).first(),
    ).toBeVisible({ timeout: 10_000 })
  })
})
