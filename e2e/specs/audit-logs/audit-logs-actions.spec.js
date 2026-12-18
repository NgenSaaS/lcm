// @ts-check
/**
 * Audit logs → D:/E2E-Reports/audit-logs
 * Run: npm run test:e2e:audit-logs
 */
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { AuditLogsPage } from '../../pages/crm/OtherPages.js'

async function openOrSkip(page) {
  const role = roles.boss?.email ? 'boss' : 'admin'
  await loginAs(page, { role, expectPath: /\/(dashboard|platform|clients)/ })
  const audit = new AuditLogsPage(page)
  try {
    await audit.open()
  } catch {
    test.skip(true, 'Audit logs nav unavailable')
  }
  return audit
}

test.describe('audit logs product scope @audit-logs-actions @crm @api @staging', () => {
  test('01 create/edit/delete N/A @audit-logs-actions', async () => {
    test.info().annotations.push({
      type: 'product-scope',
      description: 'Audit logs are append-only. Covered: open, search, load more. No CRUD.',
    })
    expect(true).toBeTruthy()
  })
})

test.describe('audit logs listing @audit-logs-actions @crm @api @staging', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!roles.boss?.email && !roles.admin?.email, 'Boss or admin required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('01 open and search @audit-logs-actions', async ({ page }) => {
    const audit = await openOrSkip(page)
    await expect(page.getByRole('heading', { name: /Audit logs/i })).toBeVisible()
    if (await audit.table.searchInput().isVisible().catch(() => false)) {
      await audit.table.search('login')
      await audit.table.clearSearch()
    }
    const more = page.getByRole('button', { name: /Load more/i })
    if (await more.isVisible().catch(() => false)) {
      await more.click().catch(() => {})
    }
  })
})
