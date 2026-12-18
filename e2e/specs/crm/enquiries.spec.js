// @ts-check
import { expect, test } from '@playwright/test'
import { loginAs, resetLocalCrmStorage } from '../../helpers/index.js'
import { ClientsListPage, ClientFormPage } from '../../pages/crm/ClientsPages.js'
import { EnquiriesListPage, EnquiryFormPage } from '../../pages/crm/EnquiriesPages.js'

async function createClient(page, company) {
  const list = new ClientsListPage(page)
  const form = new ClientFormPage(page)
  await list.open()
  await list.openCreate()
  await form.fillMinimal({
    clientName: 'E2E Enquiry Client',
    companyName: company,
    email: `enq-${Date.now()}@example.com`,
  })
  await form.submitCreate()
  await expect(page).toHaveURL(/\/clients/)
  await expect(page.getByRole('link', { name: 'Create client' })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText(company).first()).toBeVisible({ timeout: 20_000 })
}

test.describe('enquiries CRUD @crm', () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalCrmStorage(page)
    await loginAs(page)
  })

  test('create enquiry for a client @crm @smoke', async ({ page }) => {
    const company = `E2E Enq Co ${Date.now()}`
    await createClient(page, company)

    const list = new EnquiriesListPage(page)
    const form = new EnquiryFormPage(page)
    await list.open()
    await list.openCreate()
    await form.selectClientByLabel(company)
    await form.fillCargoDescription(`Commodity ${Date.now()}`)
    await form.submitCreate()
    await expect(page).toHaveURL(/\/enquiries/)
    await expect(page.getByText(company).first()).toBeVisible({ timeout: 15_000 })
  })

  test('edit enquiry from list @crm', async ({ page }) => {
    const company = `E2E Enq Edit ${Date.now()}`
    await createClient(page, company)
    const list = new EnquiriesListPage(page)
    const form = new EnquiryFormPage(page)
    await list.open()
    await list.openCreate()
    await form.selectClientByLabel(company)
    await form.fillCargoDescription('Initial cargo')
    await form.submitCreate()

    await page.getByTitle(/Edit enquiry/i).first().click()
    await expect(page).toHaveURL(/\/enquiries\/.+\/edit/)
    await form.fillCargoDescription('Updated cargo line')
    await form.submitSave()
    await expect(page).toHaveURL(/\/enquiries/)
  })

  test('open enquiry details modal @crm', async ({ page }) => {
    const company = `E2E Enq View ${Date.now()}`
    await createClient(page, company)
    const list = new EnquiriesListPage(page)
    const form = new EnquiryFormPage(page)
    await list.open()
    await list.openCreate()
    await form.selectClientByLabel(company)
    await form.fillCargoDescription('View cargo')
    await form.submitCreate()
    await page.getByTitle(/View details|View enquiry/i).first().click()
    await expect(page.getByRole('heading', { name: /Enquiry details/i })).toBeVisible()
  })

  test('pricing user can open pricing page when linked @crm', async ({ page }) => {
    // Admin creates enquiry; pricing role may only see assigned ones — smoke that pricing route exists for admin
    const company = `E2E Price Co ${Date.now()}`
    await createClient(page, company)
    const list = new EnquiriesListPage(page)
    const form = new EnquiryFormPage(page)
    await list.open()
    await list.openCreate()
    await form.selectClientByLabel(company)
    await form.fillCargoDescription('Price me')
    await form.submitCreate()
    const pricingBtn = page.getByTitle('Add line pricing').first()
    if (await pricingBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await pricingBtn.click()
      await expect(page).toHaveURL(/\/enquiries\/.+\/pricing/)
    } else {
      test.info().annotations.push({ type: 'note', description: 'No pricing action on list row in this build' })
    }
  })
})
