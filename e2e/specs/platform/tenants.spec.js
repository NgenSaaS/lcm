// @ts-check
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs } from '../../helpers/index.js'
import { roles, allowDestructive, tenantSlug } from '../../fixtures/roles.js'
import { PlatformPage } from '../../pages/platform/PlatformPage.js'

test.describe('platform tenants @api @staging', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!roles.platform.email && !roles.admin.email, 'No platform/admin credentials')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('platform page loads for platform admin @api @staging @smoke', async ({ page }) => {
    const email = roles.platform.email || roles.admin.email
    const password = roles.platform.password || roles.admin.password
    await loginAs(page, { email, password, expectPath: /\/(platform|dashboard)/ })
    const platform = new PlatformPage(page)
    await platform.goto()
    await expect(page.getByRole('button', { name: 'New tenant' })).toBeVisible()
    await expect(page.getByText('Checking session…')).toHaveCount(0)
  })

  test('create tenant with unique slug @api @staging', async ({ page }) => {
    test.skip(!allowDestructive() && process.env.E2E_MODE === 'staging', 'Set E2E_ALLOW_DESTRUCTIVE=1 for staging creates')
    const email = roles.platform.email || roles.admin.email
    const password = roles.platform.password || roles.admin.password
    await loginAs(page, { email, password, expectPath: /\/(platform|dashboard)/ })
    const platform = new PlatformPage(page)
    await platform.goto()
    await platform.openCreateModal()
    const stamp = Date.now()
    const slug = `e2e${stamp}`.slice(0, 24)
    await page.getByLabel('Slug').fill(slug)
    await page.getByLabel('Workspace name').fill(`E2E Tenant ${stamp}`)
    await page.getByLabel('First admin email').fill(`admin+${stamp}@example.com`)
    await page.getByLabel('First admin name').fill('E2E Admin')
    await page.getByRole('button', { name: 'Create tenant' }).click()
    await expect(page.getByText(slug).first()).toBeVisible({ timeout: 30_000 })
  })

  test('session survives reload without stuck gate @api @smoke', async ({ page }) => {
    const email = roles.platform.email || roles.admin.email
    const password = roles.platform.password || roles.admin.password
    await loginAs(page, { email, password, expectPath: /\/(platform|dashboard)/ })
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.getByText('Checking session…')).toHaveCount(0, { timeout: 15_000 })
    await expect(page).not.toHaveURL(/\/login/)
  })
})
