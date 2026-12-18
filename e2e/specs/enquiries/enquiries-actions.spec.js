// @ts-check
/**
 * Enquiries full actions → D:/E2E-Reports/enquiries
 * Run: npm run test:e2e:enquiries
 */
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs, createClientNamed } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { EnquiriesListPage, EnquiryFormPage } from '../../pages/crm/EnquiriesPages.js'

test.describe('enquiries CRUD @enquiries-actions @crm @api @staging', () => {
  test.describe.configure({ mode: 'serial' })
  /** @type {{ company: string, cargo: string }} */
  let ctx = { company: '', cargo: '' }

  test.beforeEach(async ({ page }) => {
    test.skip(!roles.sales?.email, 'Sales required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test.afterAll(async ({ browser }) => {
    if (!ctx.company) return
    const page = await browser.newPage({ ignoreHTTPSErrors: true, baseURL: process.env.E2E_BASE_URL })
    try {
      await prepareBrowserShell(page, { tenant: tenantSlug() })
      await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })
      const list = new EnquiriesListPage(page)
      await list.deleteBySearch(ctx.company)
    } catch { /* best-effort */ } finally {
      await page.close()
    }
  })

  test('01 create enquiry @enquiries-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })
    const t = Date.now()
    ctx.company = `E2E Enq Co ${t}`
    ctx.cargo = `Cargo ${t}`
    await createClientNamed(page, ctx.company)
    const list = new EnquiriesListPage(page)
    const form = new EnquiryFormPage(page)
    await list.open()
    await list.openCreate()
    await form.selectClientByLabel(ctx.company)
    await form.setServiceType('air')
    await form.fillCargoDescription(ctx.cargo)
    await form.submitCreate()
    await expect(page).toHaveURL(/\/enquiries(?!\/)/, { timeout: 20_000 })
    await list.table.search(ctx.company)
    await list.table.expectRowVisible(ctx.company)
  })

  test('02 view details modal @enquiries-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })
    const list = new EnquiriesListPage(page)
    await list.open()
    await list.table.search(ctx.company)
    await list.table.clickView(ctx.company)
    await expect(page.getByText(ctx.company).first()).toBeVisible()
    await list.table.closeModal()
  })

  test('03 update enquiry @enquiries-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })
    const list = new EnquiriesListPage(page)
    const form = new EnquiryFormPage(page)
    await list.open()
    await list.table.search(ctx.company)
    await list.table.clickEdit(ctx.company)
    await expect(page).toHaveURL(/\/enquiries\/.+\/edit/)
    const updated = `${ctx.cargo} Updated`
    await form.fillCargoDescription(updated)
    await form.submitSave()
    await expect(page).toHaveURL(/\/enquiries(?!\/)/, { timeout: 20_000 })
    ctx.cargo = updated
  })

  test('04 delete cancel then confirm @enquiries-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })
    const list = new EnquiriesListPage(page)
    await list.open()
    await list.table.search(ctx.company)
    await list.table.clickDelete(ctx.company)
    await list.table.cancelDeleteDialog()
    await list.table.expectRowVisible(ctx.company)
    await list.table.clickDelete(ctx.company)
    await list.table.confirmDeleteDialog()
    await expect(page.getByText(/Enquiry deleted/i).first()).toBeVisible({ timeout: 15_000 })
    ctx.company = ''
  })
})

test.describe('enquiries validation @enquiries-actions @crm @api @staging', () => {
  test.describe.configure({ mode: 'serial' })
  test.beforeEach(async ({ page }) => {
    test.skip(!roles.sales?.email, 'Sales required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('01 required client @enquiries-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })
    const list = new EnquiriesListPage(page)
    const form = new EnquiryFormPage(page)
    await list.open()
    await list.openCreate()
    await form.fillCargoDescription('No client yet')
    await form.submitExpectStay()
    await form.expectFieldError(/Select a client/i)
  })

  test('02 commodity or cargo required @enquiries-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })
    const company = `E2E EnqVal ${Date.now()}`
    await createClientNamed(page, company)
    const list = new EnquiriesListPage(page)
    const form = new EnquiryFormPage(page)
    await list.open()
    await list.openCreate()
    await form.selectClientByLabel(company)
    // Clear cargo if pre-filled
    const cargo0 = page.locator('#cargo-desc-0')
    if (await cargo0.isVisible().catch(() => false)) await cargo0.fill('')
    await form.submitExpectStay()
    await form.expectFieldError(/commodity description|cargo line|line item/i)
  })

  test('03 back to list without save @enquiries-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })
    const list = new EnquiriesListPage(page)
    const form = new EnquiryFormPage(page)
    await list.open()
    await list.openCreate()
    await form.backToList()
    await expect(page.getByRole('heading', { name: 'Enquiries', exact: true })).toBeVisible()
  })
})

test.describe('enquiries listing @enquiries-actions @crm @api @staging', () => {
  test.describe.configure({ mode: 'serial' })
  const PREFIX = `E2EEnqL_${Date.now()}`
  /** @type {string[]} */
  const companies = []

  test.beforeEach(async ({ page }) => {
    test.skip(!roles.sales?.email, 'Sales required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test.afterAll(async ({ browser }) => {
    const page = await browser.newPage({ ignoreHTTPSErrors: true, baseURL: process.env.E2E_BASE_URL })
    try {
      await prepareBrowserShell(page, { tenant: tenantSlug() })
      await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })
      const list = new EnquiriesListPage(page)
      for (const c of companies) await list.deleteBySearch(c).catch(() => {})
    } catch { /* */ } finally {
      await page.close()
    }
  })

  test('01 seed rows and table features @enquiries-actions', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })
    const list = new EnquiriesListPage(page)
    const form = new EnquiryFormPage(page)
    const sharedCompany = `${PREFIX}_client`
    companies.push(sharedCompany)
    await createClientNamed(page, sharedCompany)
    for (let i = 1; i <= 9; i++) {
      const token = `${PREFIX}_e${String(i).padStart(2, '0')}`
      await page.goto('/enquiries/new?form=full')
      await expect(page).toHaveURL(/\/enquiries\/new/)
      await form.selectClientByLabel(sharedCompany)
      await form.fillCargoDescription(token)
      const respPromise = page.waitForResponse(
        (r) => r.url().includes('/api/enquiries') && r.request().method() === 'POST',
        { timeout: 45_000 },
      )
      await form.submitCreate()
      const resp = await respPromise
      expect(resp.ok(), `enquiry create HTTP ${resp.status()}`).toBeTruthy()
      await expect(page).toHaveURL(/\/enquiries(?!\/)/, { timeout: 25_000 })
    }

    await page.goto('/enquiries')
    await expect(page).toHaveURL(/\/enquiries(?!\/)/)
    await expect(list.createLink()).toBeVisible({ timeout: 15_000 })
    // Wait out list loading skeleton before DataTable mounts
    await expect(page.getByText(/Loading/i)).toHaveCount(0, { timeout: 30_000 }).catch(() => {})
    await expect(list.table.searchInput()).toBeVisible({ timeout: 30_000 })
    await list.table.search(sharedCompany)
    await list.table.expectRowVisible(sharedCompany)
    await list.table.setStatusFilter('').catch(() => {})
    for (const h of [/^ID$/i, /^Client$/i, /^Status$/i, /^Service$/i]) {
      await list.table.sortBy(h).catch(() => {})
    }
    if (await list.table.nextPageButton().isEnabled().catch(() => false)) {
      await list.table.nextPageButton().click()
      await list.table.firstPageButton().click()
    }
    await list.table.search(`zzz-none-${Date.now()}`)
    await expect(list.table.emptyFilterMessage()).toBeVisible({ timeout: 10_000 })
    await list.table.clearSearch()
    await list.table.search(sharedCompany)
    const row = list.table.rowMatching(sharedCompany)
    await expect(row.getByTitle(/View details/i).first()).toBeVisible()
    await expect(row.getByTitle(/Edit enquiry/i).first()).toBeVisible()
  })
})
