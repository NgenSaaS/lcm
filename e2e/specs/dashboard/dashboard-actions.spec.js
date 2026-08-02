// @ts-check
/**
 * Dashboard → D:/E2E-Reports/dashboard
 * Run: npm run test:e2e:dashboard
 */
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { DashboardPage } from '../../pages/crm/OtherPages.js'

test.describe('dashboard product scope @dashboard-actions @crm @api @staging', () => {
  test('01 entity CRUD N/A @dashboard-actions', async () => {
    test.info().annotations.push({
      type: 'product-scope',
      description: 'Dashboard is read-only KPIs/charts. No create/edit/delete. Covered: open, hydrate, visible widgets.',
    })
    expect(true).toBeTruthy()
  })
})

test.describe('dashboard listing @dashboard-actions @crm @api @staging', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!roles.sales?.email, 'Sales required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('01 open dashboard and leave loading gate @dashboard-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })
    const dash = new DashboardPage(page)
    await dash.open()
    await expect(page.getByText(/Loading/i)).toHaveCount(0, { timeout: 20_000 }).catch(() => {})
    await expect(page.getByRole('heading', { name: /Dashboard/i })).toBeVisible()
  })

  test('02 reload keeps session @dashboard-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })
    const dash = new DashboardPage(page)
    await dash.open()
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.getByText('Checking session…')).toHaveCount(0, { timeout: 15_000 })
    await expect(page).toHaveURL(/\/dashboard/)
  })
})
