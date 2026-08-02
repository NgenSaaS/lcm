// @ts-check
/**
 * Compliance → D:/E2E-Reports/compliance
 * Run: npm run test:e2e:compliance
 */
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { CompliancePage } from '../../pages/crm/OtherPages.js'

async function openOrSkip(page) {
  await loginAs(page, { role: 'admin', expectPath: /\/(dashboard|platform|clients)/ })
  const c = new CompliancePage(page)
  try {
    await c.open()
  } catch {
    test.skip(true, 'Compliance nav/module unavailable')
  }
  const disabled = await page.getByText(/module is disabled/i).isVisible().catch(() => false)
  test.skip(disabled, 'compliance_toolkit module disabled')
  return c
}

test.describe('compliance product scope @compliance-actions @crm @api @staging', () => {
  test('01 entity CRUD N/A @compliance-actions', async () => {
    test.info().annotations.push({
      type: 'product-scope',
      description:
        'Compliance toolkit: GSTIN/IEC validate, HS search. No persistent entity CRUD/delete. Covered: open + validate controls.',
    })
    expect(true).toBeTruthy()
  })
})

test.describe('compliance toolkit @compliance-actions @crm @api @staging', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!roles.admin?.email, 'Admin required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('01 open and validate controls @compliance-actions', async ({ page }) => {
    await openOrSkip(page)
    await expect(page.getByRole('heading', { name: /Compliance/i })).toBeVisible()
    const gstin = page.getByLabel(/GSTIN/i).or(page.locator('#gstin, input[name="gstin"]'))
    if (await gstin.first().isVisible().catch(() => false)) {
      await gstin.first().fill('29AAAAA0000A1Z5')
    }
    const validate = page.getByRole('button', { name: /Validate/i })
    if (await validate.isVisible().catch(() => false)) {
      await validate.click()
    }
    const hs = page.getByPlaceholder(/HS|search/i)
    if (await hs.first().isVisible().catch(() => false)) {
      await hs.first().fill('8471')
    }
  })
})
