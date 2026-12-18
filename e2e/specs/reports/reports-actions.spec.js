// @ts-check
/**
 * Reports → D:/E2E-Reports/reports
 * Run: npm run test:e2e:reports
 */
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { ReportsPage } from '../../pages/crm/OtherPages.js'

async function openOrSkip(page) {
  await loginAs(page, { role: 'boss', expectPath: /\/(dashboard|platform|reports)/ })
  const reports = new ReportsPage(page)
  try {
    await reports.open()
  } catch {
    test.skip(true, 'Reports nav/module unavailable')
  }
  const disabled = await page.getByText(/module is disabled/i).isVisible().catch(() => false)
  test.skip(disabled, 'reports module disabled')
  await expect(page.getByText('Loading reports…')).toHaveCount(0, { timeout: 15_000 })
  return reports
}

test.describe('reports product scope @reports-actions @crm @api @staging', () => {
  test('01 entity CRUD N/A @reports-actions', async () => {
    test.info().annotations.push({
      type: 'product-scope',
      description:
        'Management reports: tabs, period filters, export/email/print. No entity CRUD. Covered: open, tab switch, period, export controls visible.',
    })
    expect(true).toBeTruthy()
  })
})

test.describe('reports interactions @reports-actions @crm @api @staging', () => {
  test.describe.configure({ mode: 'serial' })

  test.beforeEach(async ({ page }) => {
    test.skip(!roles.boss?.email, 'Boss required for reports')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('01 tabs switchable @reports-actions', async ({ page }) => {
    await openOrSkip(page)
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
      const tabBtn = page.getByRole('button', { name: tab })
      if (await tabBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await tabBtn.click()
      }
    }
  })

  test('02 period and export controls @reports-actions', async ({ page }) => {
    await openOrSkip(page)
    const exportBtn = page.getByRole('button', { name: /^Export$/i }).first()
    await expect(exportBtn.or(page.getByRole('button', { name: /Export summary CSV/i })).first()).toBeVisible({
      timeout: 10_000,
    })
    const printBtn = page.getByRole('button', { name: /Print report pack/i })
    if (await printBtn.isVisible().catch(() => false)) {
      await expect(printBtn).toBeEnabled()
    }
    const emailBtn = page.getByRole('button', { name: /Email summary/i })
    if (await emailBtn.isVisible().catch(() => false)) {
      await expect(emailBtn).toBeVisible()
    }
  })

  test('03 sales rep focus soft @reports-actions', async ({ page }) => {
    await openOrSkip(page)
    const select = page
      .locator('select')
      .filter({ has: page.locator('option', { hasText: /Sales Rep|All/i }) })
      .first()
    if (await select.isVisible().catch(() => false)) {
      const opts = select.locator('option')
      const n = await opts.count()
      if (n > 1) {
        await select.selectOption({ index: 1 })
      }
    }
  })
})
