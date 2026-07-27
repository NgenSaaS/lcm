// @ts-check
import { expect, test } from '@playwright/test'
import { loginAs, resetLocalCrmStorage, goToNav } from '../../helpers/index.js'
import { BulkImportPage, SettingsPage } from '../../pages/crm/OtherPages.js'

test.describe('settings and bulk import @crm', () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalCrmStorage(page)
    await loginAs(page)
  })

  test('settings page sections render @crm @smoke', async ({ page }) => {
    const settings = new SettingsPage(page)
    await settings.open()
    await expect(page.getByRole('heading', { name: /Settings/i }).first()).toBeVisible()
    // Appearance / branding sections — non-destructive
    await expect(page.getByText(/Appearance|Theme|Branding/i).first()).toBeVisible()
  })

  test('bulk import upload page @crm @smoke', async ({ page }) => {
    const bulk = new BulkImportPage(page)
    await goToNav(page, 'Bulk import')
    await expect(page).toHaveURL(/\/import\/upload/)
    await expect(page.getByRole('heading', { name: /Import|Bulk|Upload/i }).first()).toBeVisible()
    void bulk
  })

  test('import jobs page @crm', async ({ page }) => {
    await goToNav(page, 'Import jobs')
    await expect(page).toHaveURL(/\/import\/jobs/)
    await expect(page.getByRole('heading', { name: /Import|Jobs/i }).first()).toBeVisible()
  })

  test('help page @crm @smoke', async ({ page }) => {
    await goToNav(page, 'Help')
    await expect(page.getByRole('heading', { name: /User manual|Help/i }).first()).toBeVisible()
  })
})
