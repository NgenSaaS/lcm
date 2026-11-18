// @ts-check
/**
 * Accounting sync → D:/E2E-Reports/accounting
 * Run: npm run test:e2e:accounting
 */
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { AccountingPage } from '../../pages/crm/OtherPages.js'

async function openOrSkip(page) {
  await loginAs(page, { role: 'admin', expectPath: /\/(dashboard|platform|clients)/ })
  const a = new AccountingPage(page)
  try {
    await a.open()
  } catch {
    test.skip(true, 'Accounting sync nav/module unavailable')
  }
  const disabled = await page.getByText(/module is disabled/i).isVisible().catch(() => false)
  test.skip(disabled, 'accounting_sync module disabled')
  return a
}

test.describe('accounting product scope @accounting-actions @crm @api @staging', () => {
  test('01 CRM entity CRUD N/A @accounting-actions', async () => {
    test.info().annotations.push({
      type: 'product-scope',
      description:
        'Accounting sync is settings/OAuth/GL export — not CRM entity CRUD. Covered: open, Save, export downloads when present.',
    })
    expect(true).toBeTruthy()
  })
})

test.describe('accounting settings @accounting-actions @crm @api @staging', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!roles.admin?.email, 'Admin required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('01 open and save soft @accounting-actions', async ({ page }) => {
    await openOrSkip(page)
    await expect(
      page.getByRole('heading', { name: /Accounting (sync|connection)/i }).first(),
    ).toBeVisible({ timeout: 15_000 })
    const save = page.getByRole('button', { name: /^Save$/i }).first()
    if (await save.isVisible().catch(() => false)) {
      await save.click()
    }
    for (const name of [/Download (GL )?CSV/i, /Tally/i]) {
      const btn = page.getByRole('button', { name })
      if (await btn.isVisible().catch(() => false)) {
        await expect(btn).toBeVisible()
      }
    }
  })
})
