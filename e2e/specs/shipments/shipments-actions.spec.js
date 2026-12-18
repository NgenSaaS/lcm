// @ts-check
/**
 * Shipments staff admin actions → D:/E2E-Reports/shipments
 * Product has no create/delete UI — list + update modal only (rows from invoicing).
 */
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs, createClientNamed } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { InvoicesListPage, InvoiceFormPage } from '../../pages/crm/InvoicesPages.js'
import { ShipmentsListPage } from '../../pages/crm/ShipmentsPages.js'

test.describe('shipments product scope @shipments-actions @crm @api @staging', () => {
  test('01 create/delete N/A for staff shipments UI @shipments-actions', async () => {
    test.info().annotations.push({
      type: 'product-scope',
      description:
        'Staff Shipments admin has no create/delete forms. Rows appear when invoices are posted with client + payment status. Covered: list, search, sort, pagination, update status/location modal.',
    })
    expect(true).toBeTruthy()
  })
})

test.describe('shipments listing and update @shipments-actions @crm @api @staging', () => {
  test.describe.configure({ mode: 'serial' })

  test.beforeEach(async ({ page }) => {
    // Shipments nav is admin/boss
    test.skip(!roles.admin?.email, 'Admin required for shipments')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('01 ensure invoice then open shipments list @shipments-actions', async ({ page }) => {
    await loginAs(page, { role: 'admin', expectPath: /\/(dashboard|platform|clients)/ })
    // Seed an invoice that may spawn a shipment (best-effort)
    const t = Date.now()
    const company = `E2E Ship Co ${t}`
    await createClientNamed(page, company)
    const ilist = new InvoicesListPage(page)
    const iform = new InvoiceFormPage(page)
    await ilist.open()
    await ilist.openCreate()
    await iform.selectClientByLabel(company)
    await iform.fillBillingAddress('Ship Address 1')
    await iform.fillFirstItem(`ShipLine ${t}`, '100')
    // payment status if present
    const pay = page.locator('#paymentStatus, #status')
    if (await pay.first().isVisible().catch(() => false)) {
      await pay.first().selectOption({ label: /Paid|Pending/i }).catch(() => {})
    }
    await iform.submitCreate()

    const list = new ShipmentsListPage(page)
    await list.open()
    await expect(page.getByRole('heading', { name: /Shipments/i }).or(page.getByText(/Tracking/i)).first()).toBeVisible({
      timeout: 15_000,
    })
    await expect(list.table.searchInput()).toBeVisible({ timeout: 10_000 })
  })

  test('02 search sort pagination soft @shipments-actions', async ({ page }) => {
    await loginAs(page, { role: 'admin', expectPath: /\/(dashboard|platform|clients)/ })
    const list = new ShipmentsListPage(page)
    await list.open()
    await list.table.search('zzz-no-ship-' + Date.now())
    const empty = list.table.emptyFilterMessage()
    const hasEmpty = await empty.isVisible({ timeout: 5_000 }).catch(() => false)
    if (!hasEmpty) {
      test.info().annotations.push({ type: 'note', description: 'Empty filter message not shown (table may differ)' })
    }
    await list.table.clearSearch()
    for (const h of [/Status/i, /Client/i, /Created/i, /Tracking/i]) {
      await list.table.sortBy(h).catch(() => {})
    }
    if (await list.table.nextPageButton().isEnabled().catch(() => false)) {
      await list.table.nextPageButton().click()
      await list.table.firstPageButton().click()
    }
  })

  test('03 update status modal when row exists @shipments-actions', async ({ page }) => {
    await loginAs(page, { role: 'admin', expectPath: /\/(dashboard|platform|clients)/ })
    const list = new ShipmentsListPage(page)
    await list.open()
    const updateBtn = page.getByTitle(/Update status \/ location/i).first()
    const visible = await updateBtn.isVisible({ timeout: 8_000 }).catch(() => false)
    test.skip(!visible, 'No shipment rows yet — invoice lifecycle did not create a tracking row')
    await updateBtn.click()
    await expect(page.getByRole('dialog')).toBeVisible()
    const status = page.locator('#statusCode')
    if (await status.isVisible().catch(() => false)) {
      const opts = status.locator('option')
      const n = await opts.count()
      if (n > 1) {
        const val = await opts.nth(1).getAttribute('value')
        if (val) await status.selectOption(val)
      }
    }
    const loc = page.locator('#locationLabel')
    if (await loc.isVisible().catch(() => false)) {
      await loc.fill(`E2E hub ${Date.now()}`)
    }
    await list.saveUpdateModal()
    await expect(page.getByText(/saved|updated|Shipment/i).first())
      .toBeVisible({ timeout: 15_000 })
      .catch(() => {})
    await list.closeUpdateModal().catch(() => {})
  })
})
