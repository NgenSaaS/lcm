// @ts-check
/**
 * Bulk import + Import jobs → D:/E2E-Reports/bulk-import
 * Requires admin + superUser. Soft-skip if nav hidden.
 * Run: npm run test:e2e:bulk-import
 */
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs, goToNav } from '../../helpers/index.js'
import { expandSidebarAdmin } from '../../helpers/nav.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { BulkImportPage } from '../../pages/crm/OtherPages.js'

async function tryOpenUpload(page) {
  await loginAs(page, { role: 'admin', expectPath: /\/(dashboard|platform|clients)/ })
  await expandSidebarAdmin(page)
  const nav = page.getByTestId('nav-import-upload')
  const visible = await nav.isVisible({ timeout: 3_000 }).catch(() => false)
  test.skip(!visible, 'Bulk import requires admin + superUser (nav hidden)')
  const bulk = new BulkImportPage(page)
  await bulk.openUpload()
  const disabled = await page.getByText(/module is disabled/i).isVisible().catch(() => false)
  test.skip(disabled, 'bulk_import module disabled')
  return bulk
}

test.describe('bulk import product scope @bulk-import-actions @crm @api @staging', () => {
  test('01 entity CRUD N/A — upload/jobs workflow @bulk-import-actions', async () => {
    test.info().annotations.push({
      type: 'product-scope',
      description:
        'Bulk import: template download + file upload. Import jobs: list/cancel/download rejections. Not classic CRM CRUD. Requires admin+superUser.',
    })
    expect(true).toBeTruthy()
  })
})

test.describe('bulk import pages @bulk-import-actions @crm @api @staging', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!roles.admin?.email, 'Admin required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('01 upload page controls @bulk-import-actions', async ({ page }) => {
    await tryOpenUpload(page)
    await expect(page.getByRole('heading', { name: /Bulk import/i })).toBeVisible({
      timeout: 15_000,
    })
    const tpl = page.getByRole('button', { name: /Download template/i })
    if (await tpl.isVisible().catch(() => false)) {
      await expect(tpl).toBeEnabled()
    }
    await expect(
      page.getByRole('button', { name: /Upload and import/i }).or(page.getByText(/Upload/i)).first(),
    ).toBeVisible()
  })

  test('02 import jobs list soft @bulk-import-actions', async ({ page }) => {
    await tryOpenUpload(page)
    const jobsNav = page.getByRole('link', { name: /View import jobs/i })
    if (await jobsNav.isVisible().catch(() => false)) {
      await goToNav(page, 'Import jobs')
      await expect(page).toHaveURL(/\/import\/jobs/)
      await expect(page.getByRole('heading', { name: /Import jobs/i })).toBeVisible()
      const search = page.getByPlaceholder(/Search all columns/i)
      if (await search.isVisible().catch(() => false)) {
        await search.fill('zzz-no-job')
        await search.fill('')
      }
    } else {
      test.info().annotations.push({ type: 'note', description: 'Import jobs nav not visible' })
    }
  })
})
