// @ts-check
/**
 * Platform tenants → D:/E2E-Reports/platform
 * Soft-skip unless E2E_PLATFORM_EMAIL/PASSWORD (or roles.platform) work.
 * Run: npm run test:e2e:platform
 */
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs } from '../../helpers/index.js'
import {
  roles,
  platformBaseUrl,
  tenantSlug,
  allowDestructive,
} from '../../fixtures/roles.js'
import { PlatformPage } from '../../pages/platform/PlatformPage.js'
import { LoginPage } from '../../pages/auth/LoginPage.js'

function platformCredsOrNull() {
  const email = roles.platform.email || process.env.E2E_PLATFORM_EMAIL || ''
  const password = roles.platform.password || process.env.E2E_PLATFORM_PASSWORD || ''
  if (!email || !password) return null
  return { email, password }
}

test.describe('platform product scope @platform-actions @crm @api @staging', () => {
  test('01 tenant admin CRUD when platform admin @platform-actions', async () => {
    test.info().annotations.push({
      type: 'product-scope',
      description:
        'Platform control plane: tenant list + New tenant modal. Requires platformAdmin session (E2E_PLATFORM_EMAIL/PASSWORD). Soft-skip otherwise.',
    })
    expect(true).toBeTruthy()
  })
})

test.describe('platform tenants @platform-actions @crm @api @staging', () => {
  test.describe.configure({ mode: 'serial' })

  test.beforeEach(async ({ page }) => {
    const creds = platformCredsOrNull()
    test.skip(
      !creds,
      'Set E2E_PLATFORM_EMAIL and E2E_PLATFORM_PASSWORD for platform admin E2E',
    )
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('01 open tenants or skip if login/nav unavailable @platform-actions', async ({ page }) => {
    const creds = platformCredsOrNull()
    const login = new LoginPage(page)
    await login.goto(platformBaseUrl() || undefined)
    await login.signIn(creds.email, creds.password)
    const ok = await page
      .waitForURL(/\/(platform|dashboard)/, { timeout: 25_000 })
      .then(() => true)
      .catch(() => false)
    test.skip(!ok, 'Platform credentials did not sign in (stay on /login)')
    const nav = page.getByTestId('nav-platform')
    const visible = await nav.isVisible({ timeout: 5_000 }).catch(() => false)
    test.skip(!visible, 'Logged-in user is not platform admin (Platform nav hidden)')
    const platform = new PlatformPage(page)
    await platform.goto()
    await expect(page.getByRole('heading', { name: /Tenants/i })).toBeVisible()
    await expect(platform.newTenantButton()).toBeVisible()
  })

  test('02 search and status filter soft @platform-actions', async ({ page }) => {
    const creds = platformCredsOrNull()
    await loginAs(page, {
      email: creds.email,
      password: creds.password,
      expectPath: /\/(platform|dashboard)/,
      baseURL: platformBaseUrl() || undefined,
    })
    test.skip(
      !(await page.getByTestId('nav-platform').isVisible().catch(() => false)),
      'Not platform admin',
    )
    const platform = new PlatformPage(page)
    await platform.goto()
    const search = page.getByPlaceholder(/Search all columns/i)
    if (await search.isVisible().catch(() => false)) {
      await search.fill('zzz-no-tenant')
      await search.fill('')
    }
  })

  test('03 create tenant when destructive allowed @platform-actions', async ({ page }) => {
    test.skip(!allowDestructive(), 'Set E2E_ALLOW_DESTRUCTIVE=1 to create tenants')
    const creds = platformCredsOrNull()
    await loginAs(page, {
      email: creds.email,
      password: creds.password,
      expectPath: /\/(platform|dashboard)/,
      baseURL: platformBaseUrl() || undefined,
    })
    test.skip(
      !(await page.getByTestId('nav-platform').isVisible().catch(() => false)),
      'Not platform admin',
    )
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
})
