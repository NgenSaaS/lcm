// @ts-check
import { expect, test } from '@playwright/test'
import { loginAs, resetLocalCrmStorage } from '../../helpers/index.js'
import { UsersListPage, UserFormPage } from '../../pages/crm/UsersPages.js'

test.describe('users CRUD @crm', () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalCrmStorage(page)
    await loginAs(page)
  })

  test('create app user @crm @smoke', async ({ page }) => {
    const list = new UsersListPage(page)
    const form = new UserFormPage(page)
    await list.open()
    await list.openCreate()
    const stamp = Date.now()
    await form.fillCreate({
      email: `e2e.user.${stamp}@example.com`,
      name: `E2E User ${stamp}`,
      role: 'sales',
      password: 'Password1!Strong',
    })
    await form.submitCreate()
    await expect(page).toHaveURL(/\/users/)
    await expect(page.getByText(`E2E User ${stamp}`).first()).toBeVisible({ timeout: 15_000 })
  })

  test('edit user @crm', async ({ page }) => {
    const list = new UsersListPage(page)
    const form = new UserFormPage(page)
    await list.open()
    await list.openCreate()
    const stamp = Date.now()
    const name = `E2E Edit User ${stamp}`
    await form.fillCreate({
      email: `e2e.edit.${stamp}@example.com`,
      name,
      role: 'sales',
    })
    await form.submitCreate()
    await expect(page.getByText(name).first()).toBeVisible({ timeout: 15_000 })
    const row = page.getByRole('row').filter({ hasText: name })
    await row.getByTitle('Edit').click()
    await expect(page).toHaveURL(/\/users\/.+\/edit/)
    const renamed = `${name} Jr`
    await page.getByLabel('Display name').fill(renamed)
    await form.submitSave()
    await expect(page.getByText(renamed).first()).toBeVisible({ timeout: 15_000 })
  })
})
