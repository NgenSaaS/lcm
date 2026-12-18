// @ts-check
import { expect, test } from '@playwright/test'
import { loginAs, resetLocalCrmStorage, goToNav } from '../../helpers/index.js'
import { ReportsPage } from '../../pages/crm/OtherPages.js'
import { ShipmentsListPage } from '../../pages/crm/ShipmentsPages.js'

test.describe('reports and shipments @crm', () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalCrmStorage(page)
  })

  test('report tabs are visible and switchable @crm @smoke', async ({ page }) => {
    await loginAs(page, { role: 'boss' })
    const reports = new ReportsPage(page)
    await reports.open()
    await expect(page.getByRole('heading', { name: /Management reports|Reports/i }).first()).toBeVisible()
    // Wait for hydrate gate to clear
    await expect(page.getByText('Loading reports…')).toHaveCount(0, { timeout: 10_000 })
    const tabs = [
      'Executive overview',
      'Sales team performance',
      'Pipeline & enquiries',
      'Financial & AR',
      'Clients & export',
      'Operations & logistics',
      'Pricing workload',
      'Conversion & velocity',
    ]
    for (const tab of tabs) {
      const tabBtn = page.getByRole('button', { name: tab })
      await expect(tabBtn).toBeVisible({ timeout: 15_000 })
      await tabBtn.click()
      await expect(tabBtn).toBeVisible()
    }
  })

  test('sales rep focus dropdown changes focus label @crm', async ({ page }) => {
    await loginAs(page, { role: 'boss' })
    await goToNav(page, 'Reports')
    const select = page.locator('select').filter({ has: page.locator('option', { hasText: 'Sales Rep' }) }).first()
    await select.selectOption({ label: 'Sales Rep (sales)' })
    await expect(page.getByText(/Focus: Sales Rep/i).first()).toBeVisible()
  })

  test('shipments list renders @crm @smoke', async ({ page }) => {
    await loginAs(page)
    const shipments = new ShipmentsListPage(page)
    await shipments.open()
    await expect(page.getByRole('heading', { name: /Shipments/i }).first()).toBeVisible()
  })
})
