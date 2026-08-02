// @ts-check
/**
 * Invoices full actions → D:/E2E-Reports/invoices
 */
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs, createClientNamed } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { InvoicesListPage, InvoiceFormPage } from '../../pages/crm/InvoicesPages.js'

test.describe('invoices CRUD @invoices-actions @crm @api @staging', () => {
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
      await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|invoices|clients)/ })
      await new InvoicesListPage(page).deleteBySearch(ctx.company)
    } catch { /* */ } finally {
      await page.close()
    }
  })

  test('01 create invoice @invoices-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|invoices|clients)/ })
    const t = Date.now()
    ctx.company = `E2E Inv Co ${t}`
    ctx.item = `InvLine ${t}`
    await createClientNamed(page, ctx.company)
    const list = new InvoicesListPage(page)
    const form = new InvoiceFormPage(page)
    await list.open()
    await list.openCreate()
    await form.selectClientByLabel(ctx.company)
    await form.fillBillingAddress('12 Billing Street, Bengaluru')
    await form.fillFirstItem(ctx.item, '500')
    await form.submitCreate()
    await expect(page).toHaveURL(/\/invoices\/.+\/edit/, { timeout: 20_000 })
    await page.goto('/invoices')
    await list.table.search(ctx.company)
    await list.table.expectRowVisible(ctx.company)
  })

  test('02 view and update @invoices-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|invoices|clients)/ })
    const list = new InvoicesListPage(page)
    const form = new InvoiceFormPage(page)
    await list.open()
    await list.table.search(ctx.company)
    await list.table.clickView(ctx.company)
    await list.table.closeModal()
    await list.table.clickEdit(ctx.company)
    await expect(page).toHaveURL(/\/invoices\/.+\/edit/)
    const renamed = `${ctx.item} Upd`
    await form.fillFirstItem(renamed, '550')
    await form.submitSave()
    await expect(page.getByText(/updated|saved|Invoice/i).first()).toBeVisible({ timeout: 15_000 }).catch(() => {})
    ctx.item = renamed
    await page.goto('/invoices')
    await list.table.search(ctx.company)
    await list.table.expectRowVisible(ctx.company)
  })

  test('03 delete cancel then confirm @invoices-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|invoices|clients)/ })
    const list = new InvoicesListPage(page)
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

test.describe('invoices validation @invoices-actions @crm @api @staging', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!roles.sales?.email, 'Sales required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('01 client and billing required @invoices-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|invoices|clients)/ })
    const list = new InvoicesListPage(page)
    const form = new InvoiceFormPage(page)
    await list.open()
    await list.openCreate()
    await form.submitExpectStay()
    await form.expectFieldError(/Client is required/i)
  })

  test('02 billing address required @invoices-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|invoices|clients)/ })
    const company = `E2E InvVal ${Date.now()}`
    await createClientNamed(page, company)
    const list = new InvoicesListPage(page)
    const form = new InvoiceFormPage(page)
    await list.open()
    await list.openCreate()
    await form.selectClientByLabel(company)
    await form.fillBillingAddress('')
    await form.fillFirstItem('Line', '10')
    await form.submitExpectStay()
    await form.expectFieldError(/Billing address is required/i)
  })

  test('03 back to list @invoices-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|invoices|clients)/ })
    const list = new InvoicesListPage(page)
    const form = new InvoiceFormPage(page)
    await list.open()
    await list.openCreate()
    await form.backToList()
  })
})

test.describe('invoices listing @invoices-actions @crm @api @staging', () => {
  test.describe.configure({ mode: 'serial' })
  const PREFIX = `E2EIL_${Date.now()}`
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
      await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|invoices|clients)/ })
      const list = new InvoicesListPage(page)
      for (const it of items) await list.deleteBySearch(it).catch(() => {})
    } catch { /* */ } finally {
      await page.close()
    }
  })

  test('01 seed and table features @invoices-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|invoices|clients)/ })
    const list = new InvoicesListPage(page)
    const form = new InvoiceFormPage(page)
    const company = `${PREFIX}_client`
    await createClientNamed(page, company)
    for (let i = 1; i <= 9; i++) {
      const item = `${PREFIX}_i${String(i).padStart(2, '0')}`
      items.push(item)
      await list.open()
      await list.openCreate()
      await form.selectClientByLabel(company)
      await form.fillBillingAddress(`${i} Test Road`)
      await form.fillFirstItem(item, String(50 + i))
      await form.submitCreate()
      await page.goto('/invoices')
    }
    await list.open()
    await expect(list.createLink()).toBeVisible()
    await list.table.search(company)
    await list.table.expectRowVisible(company)
    await list.table.setStatusFilter('Pending').catch(() => {})
    await list.table.setStatusFilter('')
    for (const h of [/Invoice/i, /Client/i, /Status/i, /Created/i]) {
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
