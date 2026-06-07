// @ts-check
import { expect, test } from '@playwright/test'
import { loginAs, resetLocalCrmStorage, goToNav } from './helpers.js'

test.describe('client create flow', () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalCrmStorage(page)
    await loginAs(page)
    await goToNav(page, 'Clients')
  })

  test('create client and see it in list', async ({ page }) => {
    await page.getByRole('link', { name: 'Create client' }).click()
    await expect(page).toHaveURL(/\/clients\/new/)

    const company = `E2E Test Co ${Date.now()}`
    await page.getByLabel('Client name').fill('E2E Contact')
    await page.getByLabel('Company name').fill(company)
    await page.getByLabel('Email (portal login)').fill(`e2e-${Date.now()}@example.com`)
    await page.getByLabel(/^Phone/i).first().fill('+1-555-0100')

    await page.getByRole('button', { name: 'Create client' }).click()
    await expect(page).toHaveURL(/\/clients/)
    await expect(page.getByText(company).first()).toBeVisible({ timeout: 15_000 })
  })
})
