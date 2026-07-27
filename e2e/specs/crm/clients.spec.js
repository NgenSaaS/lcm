// @ts-check
import { expect, test } from '@playwright/test'
import { loginAs, resetLocalCrmStorage } from '../../helpers/index.js'
import { ClientsListPage, ClientFormPage } from '../../pages/crm/ClientsPages.js'

test.describe('clients CRUD @crm', () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalCrmStorage(page)
    await loginAs(page)
  })

  test('create client and see it in list @crm @remote @smoke', async ({ page }) => {
    const list = new ClientsListPage(page)
    const form = new ClientFormPage(page)
    await list.open()
    await list.openCreate()

    const company = `E2E Test Co ${Date.now()}`
    await form.fillMinimal({
      clientName: 'E2E Contact',
      companyName: company,
      email: `e2e-${Date.now()}@example.com`,
      phone: '+1-555-0100',
    })
    await form.submitCreate()
    await expect(page).toHaveURL(/\/clients/)
    await expect(page.getByText('Loading…').or(page.getByText('Loading clients'))).toHaveCount(0, {
      timeout: 10_000,
    }).catch(() => {})
    await expect(page.getByText(company).first()).toBeVisible({ timeout: 20_000 })
  })

  test('edit client from list @crm', async ({ page }) => {
    const list = new ClientsListPage(page)
    const form = new ClientFormPage(page)
    await list.open()
    await list.openCreate()
    const company = `E2E Edit Co ${Date.now()}`
    await form.fillMinimal({
      clientName: 'Edit Me',
      companyName: company,
      email: `edit-${Date.now()}@example.com`,
    })
    await form.submitCreate()
    await expect(page.getByText(company).first()).toBeVisible({ timeout: 15_000 })

    await page.getByTitle('Edit client').first().click()
    await expect(page).toHaveURL(/\/clients\/.+\/edit/)
    const renamed = `${company} Updated`
    await page.getByLabel('Company name').fill(renamed)
    await form.submitSave()
    await expect(page.getByText(renamed).first()).toBeVisible({ timeout: 15_000 })
  })

  test('view client details modal @crm', async ({ page }) => {
    const list = new ClientsListPage(page)
    const form = new ClientFormPage(page)
    await list.open()
    await list.openCreate()
    const company = `E2E View Co ${Date.now()}`
    await form.fillMinimal({
      clientName: 'View Me',
      companyName: company,
      email: `view-${Date.now()}@example.com`,
    })
    await form.submitCreate()
    await page.getByTitle('View details').first().click()
    await expect(page.getByRole('heading', { name: 'Client details' })).toBeVisible()
    await expect(page.getByText(company).first()).toBeVisible()
  })
})
