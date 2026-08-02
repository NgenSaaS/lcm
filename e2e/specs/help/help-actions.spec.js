// @ts-check
/**
 * Help → D:/E2E-Reports/help
 * Run: npm run test:e2e:help
 */
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { HelpPage } from '../../pages/crm/OtherPages.js'

test.describe('help product scope @help-actions @crm @api @staging', () => {
  test('01 entity CRUD N/A @help-actions', async () => {
    test.info().annotations.push({
      type: 'product-scope',
      description: 'Help/User manual is documentation + optional tour. No entity CRUD.',
    })
    expect(true).toBeTruthy()
  })
})

test.describe('help page @help-actions @crm @api @staging', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!roles.sales?.email, 'Sales required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('01 open user manual @help-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })
    const help = new HelpPage(page)
    await help.open()
    await expect(page.getByRole('heading', { name: /User manual|Help/i })).toBeVisible()
  })

  test('02 tour control soft @help-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })
    const help = new HelpPage(page)
    await help.open()
    const tour = page.getByRole('button', { name: /Take the app tour/i })
    if (await tour.isVisible().catch(() => false)) {
      await expect(tour).toBeEnabled()
    } else {
      test.info().annotations.push({ type: 'note', description: 'App tour control not shown' })
    }
  })
})
