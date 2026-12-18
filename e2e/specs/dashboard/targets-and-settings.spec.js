// @ts-check
/**
 * Monthly targets (UX-14) and the pinned Settings save bar.
 * Run: E2E_MODE=dashboard npx playwright test e2e/specs/dashboard/targets-and-settings.spec.js
 */
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'

test.describe('targets and settings save bar @dashboard-actions @crm @api', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!roles.admin?.email, 'Admin required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('set a team target and see it on the dashboard', async ({ page }) => {
    await loginAs(page, { role: 'admin', expectPath: /\/(dashboard|enquiries|clients|platform)/ })
    await page.goto('/targets')
    const box = page.locator('#tgt-team-quotations')
    await expect(box).toBeVisible({ timeout: 20_000 })
    const value = String(100 + Math.floor(Math.random() * 800))
    await box.fill(value)
    await expect(page.getByText('You have unsaved targets.')).toBeVisible()
    await page.getByRole('button', { name: 'Save targets' }).click()
    await expect(page.locator('[data-sonner-toast]', { hasText: /Targets for .* saved/ }).first()).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText('All targets saved.')).toBeVisible()

    await page.goto('/dashboard')
    await expect(page.getByText(`Target ${value}`, { exact: false }).first()).toBeVisible({ timeout: 20_000 })
  })

  test('settings bar lists unsaved sections and discards them', async ({ page }) => {
    await loginAs(page, { role: 'admin', expectPath: /\/(dashboard|enquiries|clients|platform)/ })
    await page.goto('/settings')
    const bar = page.getByTestId('settings-save-bar')
    await expect(bar).toContainText('All changes saved', { timeout: 20_000 })
    const field = page.getByLabel('Max rows per file')
    const before = await field.inputValue()
    await field.fill(String(Number(before || '10000') + 1))
    await expect(bar).toContainText('Unsaved changes in Bulk import')
    await bar.getByRole('button', { name: 'Discard' }).click()
    await expect(field).toHaveValue(before)
    await expect(bar).toContainText('All changes saved')
  })
})
