// @ts-check
import { expect, test } from '@playwright/test'
import { loginAs, resetLocalCrmStorage } from '../../helpers/index.js'
import { NavSidebar } from '../../pages/shell/NavSidebar.js'

test.describe('role matrix @smoke', () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalCrmStorage(page)
  })

  test('sales sees pipeline, not settings @smoke', async ({ page }) => {
    await loginAs(page, { role: 'sales' })
    const nav = new NavSidebar(page)
    await nav.expectVisible(['Dashboard', 'Clients', 'Enquiries', 'Quotations', 'Invoices'])
    await nav.expandAdmin()
    await expect(nav.link('Settings')).toHaveCount(0)
    await expect(nav.link('Users')).toHaveCount(0)
  })

  test('pricing cannot create clients @smoke', async ({ page }) => {
    await loginAs(page, { role: 'pricing' })
    const nav = new NavSidebar(page)
    await nav.expectVisible(['Enquiries'])
    await expect(nav.link('Clients')).toHaveCount(0)
    await nav.go('Enquiries')
    await expect(page.getByRole('link', { name: 'Create enquiry' })).toHaveCount(0)
  })

  test('boss sees reports and settings @smoke', async ({ page }) => {
    await loginAs(page, { role: 'boss' })
    const nav = new NavSidebar(page)
    await nav.expectVisible(['Reports', 'Settings', 'Users'])
  })
})
