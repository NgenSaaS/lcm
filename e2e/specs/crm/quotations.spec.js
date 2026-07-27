// @ts-check
import { expect, test } from '@playwright/test'
import { loginAs, resetLocalCrmStorage } from '../../helpers/index.js'
import { ClientsListPage, ClientFormPage } from '../../pages/crm/ClientsPages.js'
import { QuotationsListPage, QuotationFormPage } from '../../pages/crm/QuotationsPages.js'

async function ensureClient(page, company) {
  const list = new ClientsListPage(page)
  const form = new ClientFormPage(page)
  await list.open()
  await list.openCreate()
  await form.fillMinimal({
    clientName: 'Quote Client',
    companyName: company,
    email: `quote-${Date.now()}@example.com`,
  })
  await form.submitCreate()
  await expect(page).toHaveURL(/\/clients/)
  await expect(page.getByRole('link', { name: 'Create client' })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText(company).first()).toBeVisible({ timeout: 20_000 })
}

test.describe('quotations CRUD @crm', () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalCrmStorage(page)
    await loginAs(page)
  })

  test('create quotation @crm @smoke', async ({ page }) => {
    const company = `E2E Quote Co ${Date.now()}`
    await ensureClient(page, company)
    const list = new QuotationsListPage(page)
    const form = new QuotationFormPage(page)
    await list.open()
    await list.openCreate()
    await form.selectClientByLabel(company)
    await form.fillFirstItem(`Line ${Date.now()}`, '250')
    await form.submitCreate()
    await expect(page).toHaveURL(/\/quotations/)
    await expect(page.getByText(company).first()).toBeVisible({ timeout: 15_000 })
  })

  test('edit quotation @crm', async ({ page }) => {
    const company = `E2E Quote Edit ${Date.now()}`
    await ensureClient(page, company)
    const list = new QuotationsListPage(page)
    const form = new QuotationFormPage(page)
    await list.open()
    await list.openCreate()
    await form.selectClientByLabel(company)
    await form.fillFirstItem('Draft item', '10')
    await form.submitCreate()
    await page.getByTitle(/Edit quotation/i).first().click()
    await expect(page).toHaveURL(/\/quotations\/.+\/edit/)
    await form.fillFirstItem('Updated item', '99')
    await form.submitSave()
    await expect(page).toHaveURL(/\/quotations/)
  })

  test('view quotation @crm', async ({ page }) => {
    const company = `E2E Quote View ${Date.now()}`
    await ensureClient(page, company)
    const list = new QuotationsListPage(page)
    const form = new QuotationFormPage(page)
    await list.open()
    await list.openCreate()
    await form.selectClientByLabel(company)
    await form.fillFirstItem('View item', '10')
    await form.submitCreate()
    await page.getByTitle('View details').first().click()
    await expect(page.getByRole('heading', { name: 'Quotation details' })).toBeVisible()
  })
})
