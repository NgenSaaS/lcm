// @ts-check
/**
 * Quotations full actions → D:/E2E-Reports/quotations
 */
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs, createClientNamed } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { EnquiriesListPage, EnquiryFormPage } from '../../pages/crm/EnquiriesPages.js'
import { QuotationsListPage, QuotationFormPage } from '../../pages/crm/QuotationsPages.js'

async function seedClientAndEnquiry(page, company, cargo) {
  await createClientNamed(page, company)
  const elist = new EnquiriesListPage(page)
  const eform = new EnquiryFormPage(page)
  await elist.open()
  await elist.openCreate()
  await eform.selectClientByLabel(company)
  await eform.fillCargoDescription(cargo)
  await eform.submitCreate()
  await expect(page).toHaveURL(/\/enquiries(?!\/)/, { timeout: 20_000 })
}

test.describe('quotations CRUD @quotations-actions @crm @api @staging', () => {
  test.describe.configure({ mode: 'serial' })
  /** @type {{ company: string, item: string }} */
  let ctx = { company: '', item: '' }

  test.beforeEach(async ({ page }) => {
    test.skip(!roles.sales?.email, 'Sales required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test.afterAll(async ({ browser }) => {
    if (!ctx.company) return
    const page = await browser.newPage({ ignoreHTTPSErrors: true, baseURL: process.env.E2E_BASE_URL })
    try {
      await prepareBrowserShell(page, { tenant: tenantSlug() })
      await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|quotations|clients)/ })
      await new QuotationsListPage(page).deleteBySearch(ctx.company)
    } catch { /* */ } finally {
      await page.close()
    }
  })

  test('01 create quotation @quotations-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|quotations|clients)/ })
    const t = Date.now()
    ctx.company = `E2E Q Co ${t}`
    ctx.item = `QItem ${t}`
    await seedClientAndEnquiry(page, ctx.company, `Cargo for ${ctx.item}`)
    const list = new QuotationsListPage(page)
    const form = new QuotationFormPage(page)
    await list.open()
    await list.openCreate()
    await form.selectClientByLabel(ctx.company)
    await form.fillFirstItem(ctx.item, '250')
    await form.setStatus('Draft')
    await form.submitCreate()
    await expect(page).toHaveURL(/\/quotations(?!\/)/, { timeout: 20_000 })
    await list.table.search(ctx.company)
    await list.table.expectRowVisible(ctx.company)
  })

  test('02 view and update @quotations-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|quotations|clients)/ })
    const list = new QuotationsListPage(page)
    const form = new QuotationFormPage(page)
    await list.open()
    await list.table.search(ctx.company)
    await list.table.clickView(ctx.company)
    await list.table.closeModal()
    await list.table.clickEdit(ctx.company)
    await expect(page).toHaveURL(/\/quotations\/.+\/edit/)
    const renamed = `${ctx.item} Upd`
    await form.fillFirstItem(renamed, '275')
    await form.setStatus('Sent')
    await form.submitSave()
    await expect(page).toHaveURL(/\/quotations(?!\/)/, { timeout: 20_000 })
    ctx.item = renamed
    await list.table.search(ctx.company)
    await list.table.expectRowVisible(ctx.company)
  })

  test('03 delete cancel then confirm @quotations-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|quotations|clients)/ })
    const list = new QuotationsListPage(page)
    await list.open()
    await list.table.search(ctx.company)
    await list.table.clickDelete(ctx.company)
    await list.table.cancelDeleteDialog()
    await list.table.clickDelete(ctx.company)
    await list.table.confirmDeleteDialog()
    await expect(page.getByText(/Deleted/i).first()).toBeVisible({ timeout: 15_000 })
    ctx.item = ''
  })
})

test.describe('quotations validation @quotations-actions @crm @api @staging', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!roles.sales?.email, 'Sales required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('01 client and line item required @quotations-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|quotations|clients)/ })
    const list = new QuotationsListPage(page)
    const form = new QuotationFormPage(page)
    await list.open()
    await list.openCreate()
    await form.submitExpectStay()
    await form.expectFieldError(/Client is required/i)
  })

  test('02 item name required when client set @quotations-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|quotations|clients)/ })
    const company = `E2E QVal ${Date.now()}`
    await createClientNamed(page, company)
    const list = new QuotationsListPage(page)
    const form = new QuotationFormPage(page)
    await list.open()
    await list.openCreate()
    await form.selectClientByLabel(company)
    await page.getByLabel('Item name').first().fill('')
    await form.submitExpectStay()
    await form.expectFieldError(/Item name required|At least one line item/i)
  })

  test('03 back to list @quotations-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|quotations|clients)/ })
    const list = new QuotationsListPage(page)
    const form = new QuotationFormPage(page)
    await list.open()
    await list.openCreate()
    await form.backToList()
  })
})

test.describe('quotations listing @quotations-actions @crm @api @staging', () => {
  test.describe.configure({ mode: 'serial' })
  const PREFIX = `E2EQL_${Date.now()}`
  /** @type {string[]} */
  const items = []

  test.beforeEach(async ({ page }) => {
    test.skip(!roles.sales?.email, 'Sales required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test.afterAll(async ({ browser }) => {
    const page = await browser.newPage({ ignoreHTTPSErrors: true, baseURL: process.env.E2E_BASE_URL })
    try {
      await prepareBrowserShell(page, { tenant: tenantSlug() })
      await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|quotations|clients)/ })
      const list = new QuotationsListPage(page)
      for (const it of items) await list.deleteBySearch(it).catch(() => {})
    } catch { /* */ } finally {
      await page.close()
    }
  })

  test('01 seed and table features @quotations-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|quotations|clients)/ })
    const list = new QuotationsListPage(page)
    const form = new QuotationFormPage(page)
    const company = `${PREFIX}_client`
    await createClientNamed(page, company)
    for (let i = 1; i <= 9; i++) {
      const item = `${PREFIX}_i${String(i).padStart(2, '0')}`
      items.push(item)
      await list.open()
      await list.openCreate()
      await form.selectClientByLabel(company)
      await form.fillFirstItem(item, String(100 + i))
      if (i % 3 === 0) await form.setStatus('Sent').catch(() => {})
      await form.submitCreate()
      await expect(page).toHaveURL(/\/quotations(?!\/)/, { timeout: 25_000 })
    }
    await list.open()
    await expect(list.createLink()).toBeVisible()
    await list.table.search(company)
    await list.table.expectRowVisible(company)
    await list.table.setStatusFilter('Draft').catch(() => {})
    await list.table.setStatusFilter('')
    for (const h of [/Quote/i, /Client/i, /Status/i, /Created/i]) {
      await list.table.sortBy(h).catch(() => {})
    }
    if (await list.table.nextPageButton().isEnabled().catch(() => false)) {
      await list.table.nextPageButton().click()
      await list.table.firstPageButton().click()
    }
    await list.table.search(`zzz-${Date.now()}`)
    await expect(list.table.emptyFilterMessage()).toBeVisible({ timeout: 10_000 })
  })
})
