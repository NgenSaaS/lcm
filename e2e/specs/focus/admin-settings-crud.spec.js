// @ts-check
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs, goToNav } from '../../helpers/index.js'
import { tenantSlug } from '../../fixtures/roles.js'
import { SettingsPage } from '../../pages/crm/OtherPages.js'
import { UsersListPage, UserFormPage } from '../../pages/crm/UsersPages.js'

test.describe('admin settings + users @focus @staging', () => {
  test.beforeEach(async ({ page }) => {
    const mode = String(process.env.E2E_MODE || '').toLowerCase()
    test.skip(mode !== 'api' && mode !== 'staging' && mode !== 'focus', 'Requires E2E_MODE=api|staging')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
    await loginAs(page, { role: 'admin' })
  })

  test('users list and create staff @focus @staging', async ({ page }) => {
    test.setTimeout(90_000)
    const list = new UsersListPage(page)
    const form = new UserFormPage(page)
    await list.open()
    await list.openCreate()
    const stamp = Date.now()
    const name = `Focus Staff ${stamp}`
    const email = `focus.staff.${stamp}@example.com`
    await form.fillCreate({
      email,
      name,
      role: 'sales',
      password: 'FocusStaff1!',
    })
    const respPromise = page.waitForResponse(
      (r) =>
        r.url().includes('/api/users') &&
        r.request().method() === 'POST' &&
        r.status() < 500,
      { timeout: 30_000 },
    )
    await form.submitCreate()
    const resp = await respPromise
    expect(resp.ok(), `create user status ${resp.status()}`).toBeTruthy()
    await expect(page).toHaveURL(/\/users$/, { timeout: 20_000 })
    const search = page.getByPlaceholder(/Search all columns/i)
    if (await search.isVisible({ timeout: 2000 }).catch(() => false)) {
      await search.fill(email)
    }
    await expect(page.getByText(name).or(page.getByText(email)).first()).toBeVisible({
      timeout: 20_000,
    })
  })

  test('settings branding sections visible + save attempts @focus @staging', async ({ page }) => {
    test.setTimeout(90_000)
    const settings = new SettingsPage(page)
    await settings.open()
    await expect(page.getByRole('heading', { name: /Settings/i }).first()).toBeVisible()
    await expect(page.getByText(/Appearance|Theme|Branding|Company/i).first()).toBeVisible()

    const companyInput = page
      .getByLabel(/Company name|Display name|Brand name/i)
      .or(page.locator('#companyName, #brandName, input[name="companyName"]'))
      .first()
    if (await companyInput.isVisible({ timeout: 4000 }).catch(() => false)) {
      const current = await companyInput.inputValue().catch(() => '')
      const next = current.includes('Focus') ? current : `${current || 'Alpha'} Focus`.trim()
      await companyInput.fill(next)
      const save = page.getByRole('button', { name: /Save/i }).first()
      if (await save.isVisible({ timeout: 2000 }).catch(() => false)) {
        const respPromise = page
          .waitForResponse(
            (r) =>
              r.url().includes('/api/settings') &&
              (r.request().method() === 'PUT' || r.request().method() === 'PATCH') &&
              r.status() < 500,
            { timeout: 20_000 },
          )
          .catch(() => null)
        await save.click()
        await respPromise
      }
      await page.reload({ waitUntil: 'domcontentloaded' })
      await settings.open()
      await expect(companyInput).toBeVisible({ timeout: 10_000 })
    }
  })

  test('bulk import page reachable @focus @staging', async ({ page }) => {
    await goToNav(page, 'Bulk import')
    await expect(page).toHaveURL(/\/import\/upload/)
  })
})
