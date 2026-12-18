// @ts-check
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs, goToNav } from '../../helpers/index.js'
import { tenantSlug } from '../../fixtures/roles.js'
import { NavSidebar } from '../../pages/shell/NavSidebar.js'
import { ClientsListPage } from '../../pages/crm/ClientsPages.js'
import { EnquiriesListPage } from '../../pages/crm/EnquiriesPages.js'
import { SettingsPage } from '../../pages/crm/OtherPages.js'

test.describe('boss read / ops @focus @staging', () => {
  test.beforeEach(async ({ page }) => {
    const mode = String(process.env.E2E_MODE || '').toLowerCase()
    test.skip(mode !== 'api' && mode !== 'staging' && mode !== 'focus', 'Requires E2E_MODE=api|staging')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
    await loginAs(page, { role: 'boss', expectPath: /\/(dashboard|reports|clients)/ })
  })

  test('pipeline lists open @focus @staging', async ({ page }) => {
    const clients = new ClientsListPage(page)
    await clients.open()
    await expect(page.getByRole('heading', { name: /Clients/i }).first()).toBeVisible()

    const enquiries = new EnquiriesListPage(page)
    await enquiries.open()
    await expect(page.getByRole('heading', { name: 'Enquiries', exact: true }).first()).toBeVisible()

    await goToNav(page, 'Quotations')
    await expect(page).toHaveURL(/\/quotations/)
    await goToNav(page, 'Invoices')
    await expect(page).toHaveURL(/\/invoices/)
  })

  test('settings view available @focus @staging', async ({ page }) => {
    const nav = new NavSidebar(page)
    await nav.expectVisible(['Settings'])
    const settings = new SettingsPage(page)
    await settings.open()
    await expect(page.getByRole('heading', { name: /Settings/i }).first()).toBeVisible()
  })
})
