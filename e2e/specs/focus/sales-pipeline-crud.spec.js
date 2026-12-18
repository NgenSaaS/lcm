// @ts-check
import { expect, test } from '@playwright/test'
import {
  prepareBrowserShell,
  loginAs,
  createClientFull,
  fillEnquiryMultiLineWithAssignments,
} from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { ClientsListPage, ClientFormPage } from '../../pages/crm/ClientsPages.js'
import { QuotationsListPage } from '../../pages/crm/QuotationsPages.js'
import { InvoicesListPage } from '../../pages/crm/InvoicesPages.js'

test.describe.serial('sales pipeline CRUD @focus @staging', () => {
  /** @type {{ company: string, email: string, clientId: string, lineDesc: string }} */
  const ctx = { company: '', email: '', clientId: '', lineDesc: '' }

  test.beforeEach(async ({ page }) => {
    const mode = String(process.env.E2E_MODE || '').toLowerCase()
    test.skip(mode !== 'api' && mode !== 'staging' && mode !== 'focus', 'Requires E2E_MODE=api|staging')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('client create + edit persists @focus @staging', async ({ page }) => {
    test.setTimeout(120_000)
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })
    const stamp = Date.now()
    ctx.company = `Focus Sales Co ${stamp}`
    ctx.email = `focus+sales-${stamp}@example.com`
    const created = await createClientFull(page, {
      clientName: 'Focus Contact',
      companyName: ctx.company,
      email: ctx.email,
      phone: '+91-90000-11111',
      address: '1 Focus Street',
      city: 'Bengaluru',
      gstTaxId: '29AAAAA0000A1Z5',
      industry: 'Logistics',
      notes: 'focus-group sales CRUD',
    })
    ctx.clientId = created.id
    expect(ctx.clientId).toBeTruthy()

    const list = new ClientsListPage(page)
    await list.open()
    const search = page.getByPlaceholder(/Search all columns/i)
    if (await search.isVisible({ timeout: 2000 }).catch(() => false)) {
      await search.fill(ctx.email)
    }
    await page.getByTitle('Edit client').first().click()
    await expect(page).toHaveURL(/\/clients\/.+\/edit/)
    const renamed = `${ctx.company} Updated`
    await page.getByLabel('Company name').fill(renamed)
    const form = new ClientFormPage(page)
    await form.submitSave()
    ctx.company = renamed
    await expect(page.getByText(renamed).first()).toBeVisible({ timeout: 20_000 })
  })

  test('enquiry multi-line create @focus @staging', async ({ page }) => {
    test.setTimeout(120_000)
    test.skip(!ctx.email, 'Client step missing')
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })
    const stamp = Date.now()
    ctx.lineDesc = `Focus air line ${stamp}`
    // Prefer company name (select labels are Company · email); email as fallback.
    const enq = await fillEnquiryMultiLineWithAssignments(page, {
      companyLabel: ctx.company || ctx.email,
      line1Desc: ctx.lineDesc,
      line2Desc: `Focus sea line ${stamp}`,
      pricingEmail: roles.pricing.email,
      pricing2Email: roles.pricing2.email,
    })
    expect(enq.id).toBeTruthy()
    // List columns may omit cargo text; assert create round-trip via GET.
    const got = await page.evaluate(
      async ({ id, line }) => {
        const r = await fetch(`/api/enquiries/${encodeURIComponent(id)}`, { credentials: 'include' })
        if (!r.ok) return { ok: false, status: r.status }
        const body = await r.json()
        const blob = JSON.stringify(body)
        const lines = body.lineItems || []
        return { ok: true, hasLine: blob.includes(line), lineCount: lines.length }
      },
      { id: enq.id, line: ctx.lineDesc },
    )
    expect(got.ok, `GET enquiry failed ${got.status || ''}`).toBeTruthy()
    expect(got.hasLine || got.lineCount > 0).toBeTruthy()
  })

  test('quotation + invoice create pages open @focus @staging', async ({ page }) => {
    test.setTimeout(90_000)
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })
    const quotes = new QuotationsListPage(page)
    await quotes.open()
    await expect(page.getByRole('heading', { name: /Quotations/i }).first()).toBeVisible()
    await quotes.openCreate()
    await expect(page).toHaveURL(/\/quotations\/new/)

    const invoices = new InvoicesListPage(page)
    await invoices.open()
    await expect(page.getByRole('heading', { name: /Invoices/i }).first()).toBeVisible()
    await invoices.openCreate()
    await expect(page).toHaveURL(/\/invoices\/new/)
  })
})
