// @ts-check
/**
 * UX-03 quick enquiry: the default New enquiry screen.
 * Run: npx playwright test e2e/specs/enquiries/quick-enquiry.spec.js
 */
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs, createClientNamed } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { EnquiriesListPage } from '../../pages/crm/EnquiriesPages.js'

test.describe('quick enquiry @enquiries-actions @crm @api', () => {
  let company = ''

  test.beforeEach(async ({ page }) => {
    test.skip(!roles.sales?.email, 'Sales required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test.afterAll(async ({ browser }) => {
    if (!company) return
    const page = await browser.newPage({ ignoreHTTPSErrors: true, baseURL: process.env.E2E_BASE_URL })
    try {
      await prepareBrowserShell(page, { tenant: tenantSlug() })
      await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })
      await new EnquiriesListPage(page).deleteBySearch(company)
    } finally {
      await page.close()
    }
  })

  test('shows what is missing, then creates one enquiry', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })
    company = `E2E Quick ${Date.now()}`
    await createClientNamed(page, company)
    const list = new EnquiriesListPage(page)
    await list.open()
    await list.openQuickCreate()

    await page.getByTestId('quick-enquiry-submit').click()
    await expect(page.getByTestId('form-error-summary')).toBeVisible()
    await expect(page).toHaveURL(/\/enquiries\/new/)

    const sel = page.locator('#clientId')
    await expect.poll(async () => sel.locator('option').count(), { timeout: 30_000 }).toBeGreaterThan(1)
    await sel.selectOption({ label: company })
    await page.locator('#quick-from').fill('Chennai')
    await page.locator('#quick-to').fill('Rotterdam')
    await page.getByRole('radio', { name: 'Sea' }).click()
    await page.getByRole('radio', { name: 'Export' }).click()
    await page.locator('#cargo-desc-0').fill('12 pallets of auto parts')
    await expect(page.getByTestId('form-error-summary')).toHaveCount(0)

    let posts = 0
    page.on('request', (r) => {
      if (r.url().includes('/api/enquiries') && r.method() === 'POST') posts += 1
    })
    const submit = page.getByTestId('quick-enquiry-submit')
    await submit.dblclick()
    await expect(page).toHaveURL(/\/enquiries(?!\/)/, { timeout: 20_000 })
    expect(posts, 'double click must not create two enquiries').toBeLessThanOrEqual(1)
    await list.table.search(company)
    await list.table.expectRowVisible(company)
  })
})
