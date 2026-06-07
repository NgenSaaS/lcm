// @ts-check
import { expect, test } from '@playwright/test'
import { loginAs, resetLocalCrmStorage, goToNav } from './helpers.js'

test.describe('reports UI', () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalCrmStorage(page)
    await loginAs(page, { email: 'boss@demo.com' })
    await goToNav(page, 'Reports')
  })

  test('report tabs are visible and switchable', async ({ page }) => {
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
      await page.getByRole('button', { name: tab }).click()
      await expect(page.getByRole('button', { name: tab })).toBeVisible()
    }
  })

  test('sales rep focus dropdown changes focus label', async ({ page }) => {
    const select = page.locator('select').filter({ has: page.locator('option', { hasText: 'Sales Rep' }) }).first()
    await select.selectOption({ label: 'Sales Rep (sales)' })
    await expect(page.getByText(/Focus: Sales Rep/i).first()).toBeVisible()
  })
})
