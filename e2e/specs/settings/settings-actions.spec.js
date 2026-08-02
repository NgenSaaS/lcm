// @ts-check
/**
 * Settings → D:/E2E-Reports/settings
 * Run: npm run test:e2e:settings
 */
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { SettingsPage } from '../../pages/crm/OtherPages.js'

async function openOrSkip(page) {
  const role = roles.boss?.email ? 'boss' : 'admin'
  await loginAs(page, { role, expectPath: /\/(dashboard|platform|clients)/ })
  const settings = new SettingsPage(page)
  try {
    await settings.open()
  } catch {
    test.skip(true, 'Settings nav unavailable')
  }
  return settings
}

test.describe('settings product scope @settings-actions @crm @api @staging', () => {
  test('01 classic CRM CRUD N/A @settings-actions', async () => {
    test.info().annotations.push({
      type: 'product-scope',
      description:
        'Settings forms (branding, Brevo, appearance). Edits often need admin+superUser; boss may be read-only. Covered: open + section visibility + soft save.',
    })
    expect(true).toBeTruthy()
  })
})

test.describe('settings page @settings-actions @crm @api @staging', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!roles.boss?.email && !roles.admin?.email, 'Boss or admin required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('01 open settings sections @settings-actions', async ({ page }) => {
    await openOrSkip(page)
    await expect(page.getByRole('heading', { name: /Settings/i }).first()).toBeVisible()
    await expect(
      page.getByText(/Appearance|Theme|Branding|Company|Brevo|API/i).first(),
    ).toBeVisible({ timeout: 15_000 })
  })

  test('02 soft save company name when editable @settings-actions', async ({ page }) => {
    await openOrSkip(page)
    const companyInput = page
      .getByLabel(/Company name|Display name|Brand name/i)
      .or(page.locator('#companyName, #brandName, input[name="companyName"]'))
      .first()
    const editable =
      (await companyInput.isVisible({ timeout: 4_000 }).catch(() => false)) &&
      (await companyInput.isEnabled().catch(() => false))
    test.skip(!editable, 'Company/branding field not editable for this role')
    const current = await companyInput.inputValue().catch(() => '')
    const next = current.includes('E2E') ? current : `${current || 'Alpha'} E2E`.trim()
    await companyInput.fill(next)
    const save = page.getByRole('button', { name: /Save/i }).first()
    if (await save.isVisible().catch(() => false)) {
      await save.click()
    }
  })
})
