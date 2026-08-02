// @ts-check
/**
 * Staff Clients full CRUD (@clients-actions).
 * Videos + HTML: D:/E2E-Reports/clients
 * Run: npm run test:e2e:clients  (requires E2E_BASE_URL)
 */
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { ClientsListPage, ClientFormPage } from '../../pages/crm/ClientsPages.js'

const stamp = () => Date.now()

test.describe('clients CRUD @clients-actions @crm @api @staging', () => {
  test.describe.configure({ mode: 'serial' })

  /** @type {{ company: string, email: string, clientName: string, id?: string }} */
  let created = { company: '', email: '', clientName: '' }

  test.beforeEach(async ({ page }) => {
    test.skip(!roles.sales?.email, 'Sales credentials required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test.afterAll(async ({ browser }) => {
    if (!created.company) return
    const page = await browser.newPage({
      ignoreHTTPSErrors: true,
      baseURL: process.env.E2E_BASE_URL,
    })
    try {
      await prepareBrowserShell(page, { tenant: tenantSlug() })
      await loginAs(page, {
        role: 'sales',
        expectPath: /\/(dashboard|enquiries|clients|quotations)/,
      })
      const list = new ClientsListPage(page)
      await list.deleteBySearch(created.company)
    } catch {
      /* best-effort cleanup */
    } finally {
      await page.close()
    }
  })

  test('01 create full client @clients-actions', async ({ page }) => {
    await loginAs(page, {
      role: 'sales',
      expectPath: /\/(dashboard|enquiries|clients|quotations)/,
    })
    const list = new ClientsListPage(page)
    const form = new ClientFormPage(page)
    const t = stamp()
    created = {
      company: `E2E Clients Co ${t}`,
      email: `e2e-clients-${t}@example.com`,
      clientName: `E2E Contact ${t}`,
    }

    await list.open()
    await list.openCreate()

    const respPromise = page.waitForResponse(
      (r) =>
        r.url().includes('/api/clients') &&
        r.request().method() === 'POST' &&
        (r.status() === 201 || r.status() === 200),
      { timeout: 45_000 },
    )

    await form.fillFull({
      clientName: created.clientName,
      companyName: created.company,
      email: created.email,
      phone: '+91-98765-43210',
      alternatePhone: '+91-98765-00000',
      address: '12 MG Road',
      industry: 'Logistics',
      contactPersonName: 'Priya Nair',
      contactPersonRole: 'Ops',
      contactPersonEmail: `contact-${t}@example.com`,
      notes: 'Playwright clients suite',
      status: 'Active',
    })
    await form.submitCreate()
    const resp = await respPromise
    const json = await resp.json().catch(() => ({}))
    created.id = json.id || ''

    await expect(page).toHaveURL(/\/clients(?!\/)/, { timeout: 20_000 })
    await expect(page.getByText(/Client created/i).first()).toBeVisible({ timeout: 15_000 })
    await list.search(created.company)
    await list.expectRowVisible(created.company)
  })

  test('02 view details modal @clients-actions', async ({ page }) => {
    await loginAs(page, {
      role: 'sales',
      expectPath: /\/(dashboard|enquiries|clients|quotations)/,
    })
    const list = new ClientsListPage(page)
    await list.open()
    await list.openBySearch(created.company)
    await list.clickView(created.company)
    await expect(page.getByText(created.company).first()).toBeVisible()
    await expect(page.getByText(created.email).first()).toBeVisible()
    await list.closeDetailsModal()
  })

  test('03 deep-link detail page when id known @clients-actions', async ({ page }) => {
    test.skip(!created.id, 'Create did not return client id')
    await loginAs(page, {
      role: 'sales',
      expectPath: /\/(dashboard|enquiries|clients|quotations)/,
    })
    await page.goto(`/clients/${created.id}`)
    await expect(
      page.getByText(created.company).or(page.getByText(created.clientName)).first(),
    ).toBeVisible({ timeout: 20_000 })
  })

  test('04 update client @clients-actions', async ({ page }) => {
    await loginAs(page, {
      role: 'sales',
      expectPath: /\/(dashboard|enquiries|clients|quotations)/,
    })
    const list = new ClientsListPage(page)
    const form = new ClientFormPage(page)
    await list.open()
    await list.openBySearch(created.company)
    await list.clickEdit(created.company)

    const renamed = `${created.company} Updated`
    await page.getByLabel('Company name').fill(renamed)
    await page.locator('#contactPersonName').fill('Updated Contact')
    await page.locator('#status').selectOption('Inactive')
    await form.submitSave()
    await expect(page.getByText(/Client updated/i).first()).toBeVisible({ timeout: 15_000 })
    await expect(page).toHaveURL(/\/clients(?!\/)/, { timeout: 20_000 })

    created.company = renamed
    await list.search(created.company)
    await list.expectRowVisible(created.company)
    await expect(list.rowMatching(created.company).getByText('Inactive')).toBeVisible({
      timeout: 10_000,
    })
  })

  test('05 delete cancel then confirm @clients-actions', async ({ page }) => {
    await loginAs(page, {
      role: 'sales',
      expectPath: /\/(dashboard|enquiries|clients|quotations)/,
    })
    const list = new ClientsListPage(page)
    await list.open()
    await list.openBySearch(created.company)

    await list.clickDelete(created.company)
    await list.cancelDeleteDialog()
    await list.expectRowVisible(created.company)

    await list.clickDelete(created.company)
    await list.confirmDeleteDialog()
    await expect(page.getByText(/Client deleted/i).first()).toBeVisible({ timeout: 15_000 })
    await list.search(created.company)
    await expect(list.emptyFilterMessage().or(page.getByText(created.company))).toBeVisible({
      timeout: 10_000,
    })
    // Prefer empty message; if company text still matches elsewhere, assert row gone
    const stillThere = await list.rowMatching(created.company).isVisible().catch(() => false)
    expect(stillThere).toBeFalsy()
    created.company = '' // afterAll skip
  })
})
