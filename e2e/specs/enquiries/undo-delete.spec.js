// @ts-check
/**
 * Undo after delete: toast Undo and the Recently deleted page.
 * Run: E2E_MODE=enquiries npx playwright test e2e/specs/enquiries/undo-delete.spec.js
 */
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs, createClientNamed } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { EnquiriesListPage } from '../../pages/crm/EnquiriesPages.js'

test.describe('undo after delete @enquiries-actions @crm @api', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!roles.sales?.email, 'Sales required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('delete, undo from the toast, delete again, restore from Recently deleted', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })
    const company = `E2E Undo ${Date.now()}`
    await createClientNamed(page, company)
    const list = new EnquiriesListPage(page)
    await list.open()
    await list.openQuickCreate()
    const sel = page.locator('#clientId')
    await expect.poll(async () => sel.locator('option').count(), { timeout: 30_000 }).toBeGreaterThan(1)
    await sel.selectOption({ label: company })
    await page.locator('#quick-from').fill('Chennai')
    await page.locator('#quick-to').fill('Dubai')
    await page.getByRole('radio', { name: 'Air' }).click()
    await page.getByRole('radio', { name: 'Export' }).click()
    await page.locator('#cargo-desc-0').fill('Undo test cargo')
    await page.getByTestId('quick-enquiry-submit').click()
    await expect(page).toHaveURL(/\/enquiries(?!\/)/, { timeout: 20_000 })

    const deleteRow = async () => {
      await list.table.search(company)
      await list.table.expectRowVisible(company)
      await page.locator('tbody tr', { hasText: company }).first().getByRole('button', { name: 'Delete' }).click()
      await page.getByRole('dialog').getByRole('button', { name: /^Delete$/ }).click()
      await expect(page.getByText(/Enquiry deleted/i).first()).toBeVisible({ timeout: 15_000 })
    }

    await deleteRow()
    await expect(page.locator('tbody tr', { hasText: company })).toHaveCount(0, { timeout: 15_000 })
    await page.locator('[data-sonner-toast]').getByRole('button', { name: 'Undo' }).first().click()
    await expect(page.getByText(/Enquiry restored/i).first()).toBeVisible({ timeout: 15_000 })
    await list.table.search(company)
    await list.table.expectRowVisible(company)

    await deleteRow()
    await page.goto('/recently-deleted')
    const row = page.locator('tbody tr', { hasText: company }).first()
    await expect(row).toBeVisible({ timeout: 15_000 })
    await row.getByRole('button', { name: /Restore/ }).click()
    await expect(page.getByText(/Enquiry restored/i).first()).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText('Restored just now')).toBeVisible()
  })
})
