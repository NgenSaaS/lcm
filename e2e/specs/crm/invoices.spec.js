// @ts-check
import { expect, test } from '@playwright/test'
import { loginAs, resetLocalCrmStorage } from '../../helpers/index.js'
import { ClientsListPage, ClientFormPage } from '../../pages/crm/ClientsPages.js'
import { InvoicesListPage, InvoiceFormPage } from '../../pages/crm/InvoicesPages.js'

async function ensureClient(page, company) {
  const list = new ClientsListPage(page)
  const form = new ClientFormPage(page)
  await list.open()
  await list.openCreate()
  await form.fillMinimal({
    clientName: 'Invoice Client',
    companyName: company,
    email: `inv-${Date.now()}@example.com`,
  })
  await form.submitCreate()
  await expect(page).toHaveURL(/\/clients/)
  await expect(page.getByRole('link', { name: 'Create client' })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText(company).first()).toBeVisible({ timeout: 20_000 })
}

test.describe('invoices CRUD @crm', () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalCrmStorage(page)
    await loginAs(page)
  })

  test('create invoice @crm @smoke', async ({ page }) => {
    const company = `E2E Inv Co ${Date.now()}`
    await ensureClient(page, company)
    const list = new InvoicesListPage(page)
    const form = new InvoiceFormPage(page)
    await list.open()
    await list.openCreate()
    await form.selectClientByLabel(company)
    await form.fillBillingAddress('100 Test Street')
    await form.fillFirstItem(`Service ${Date.now()}`, '75')
    await form.submitCreate()
    await expect(page.getByRole('heading', { name: /Edit invoice|New invoice/i }).first()).toBeVisible()
    await expect(page.getByText(/Invoice created/i).first()).toBeVisible({ timeout: 10_000 })
  })

  test('edit invoice @crm', async ({ page }) => {
    const company = `E2E Inv Edit ${Date.now()}`
    await ensureClient(page, company)
    const list = new InvoicesListPage(page)
    const form = new InvoiceFormPage(page)
    await list.open()
    await list.openCreate()
    await form.selectClientByLabel(company)
    await form.fillBillingAddress('1 Edit Rd')
    await form.fillFirstItem('Draft', '5')
    await form.submitCreate()
    await page.getByTitle(/Edit invoice/i).first().click()
    await expect(page).toHaveURL(/\/invoices\/.+\/edit/)
    await form.fillBillingAddress('2 Updated Rd')
    await form.submitSave()
    await expect(page).toHaveURL(/\/invoices/)
  })

  test('view invoice @crm', async ({ page }) => {
    const company = `E2E Inv View ${Date.now()}`
    await ensureClient(page, company)
    const list = new InvoicesListPage(page)
    const form = new InvoiceFormPage(page)
    await list.open()
    await list.openCreate()
    await form.selectClientByLabel(company)
    await form.fillBillingAddress('View Ave')
    await form.fillFirstItem('View', '5')
    await form.submitCreate()
    await page.getByTitle('View details').first().click()
    await expect(page.getByRole('heading', { name: 'Invoice details' })).toBeVisible()
  })
})
