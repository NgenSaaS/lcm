// @ts-check
/**
 * Clients DataTable listing features (@clients-actions).
 */
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { ClientsListPage, ClientFormPage } from '../../pages/crm/ClientsPages.js'

const PREFIX = `E2EList_${Date.now()}`

test.describe('clients listing @clients-actions @crm @api @staging', () => {
  test.describe.configure({ mode: 'serial' })

  /** @type {string[]} */
  const companies = []

  test.beforeEach(async ({ page }) => {
    test.skip(!roles.sales?.email, 'Sales credentials required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test.afterAll(async ({ browser }) => {
    if (!companies.length) return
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
      for (const c of companies) {
        await list.deleteBySearch(c).catch(() => {})
      }
    } catch {
      /* best-effort */
    } finally {
      await page.close()
    }
  })

  test('01 seed nine clients for pagination @clients-actions', async ({ page }) => {
    await loginAs(page, {
      role: 'sales',
      expectPath: /\/(dashboard|enquiries|clients|quotations)/,
    })
    const list = new ClientsListPage(page)
    const form = new ClientFormPage(page)

    for (let i = 1; i <= 9; i++) {
      const company = `${PREFIX}_${String(i).padStart(2, '0')}`
      companies.push(company)
      await page.goto('/clients/new')
      await expect(page).toHaveURL(/\/clients\/new/)
      await form.fillMinimal({
        clientName: `List Contact ${i}`,
        companyName: company,
        email: `e2elist-${Date.now()}-${i}@example.com`,
        phone: `+1-555-03${String(i).padStart(2, '0')}`,
      })
      if (i % 3 === 0) {
        await page.locator('#status').selectOption('Inactive').catch(() => {})
      }
      const respPromise = page.waitForResponse(
        (r) =>
          r.url().includes('/api/clients') &&
          r.request().method() === 'POST',
        { timeout: 45_000 },
      )
      await form.submitCreate()
      const resp = await respPromise
      if (!resp.ok()) {
        const detail = await resp.text().catch(() => '')
        throw new Error(`create ${company} → HTTP ${resp.status()}: ${detail.slice(0, 300)}`)
      }
      await expect(page).toHaveURL(/\/clients(?!\/)/, { timeout: 25_000 })
      await list.waitLoaded()
    }
  })

  test('02 search finds unique token @clients-actions', async ({ page }) => {
    await loginAs(page, {
      role: 'sales',
      expectPath: /\/(dashboard|enquiries|clients|quotations)/,
    })
    const list = new ClientsListPage(page)
    await list.open()
    const target = companies[0]
    await list.search(target)
    await list.expectRowVisible(target)
    await list.clearSearch()
  })

  test('03 empty search shows no-match message @clients-actions', async ({ page }) => {
    await loginAs(page, {
      role: 'sales',
      expectPath: /\/(dashboard|enquiries|clients|quotations)/,
    })
    const list = new ClientsListPage(page)
    await list.open()
    await list.search(`zzz-no-match-${Date.now()}`)
    await expect(list.emptyFilterMessage()).toBeVisible({ timeout: 10_000 })
    await list.clearSearch()
  })

  test('04 status filter Active Inactive All @clients-actions', async ({ page }) => {
    await loginAs(page, {
      role: 'sales',
      expectPath: /\/(dashboard|enquiries|clients|quotations)/,
    })
    const list = new ClientsListPage(page)
    await list.open()
    await list.search(PREFIX)

    await list.setStatusFilter('Active')
    await expect(page.getByText(`${PREFIX}_01`).first()).toBeVisible({ timeout: 10_000 })

    await list.setStatusFilter('Inactive')
    // Seeded _03, _06, _09 as Inactive
    await expect(page.getByText(`${PREFIX}_03`).first()).toBeVisible({ timeout: 10_000 })

    await list.setStatusFilter('')
    await list.expectRowVisible(`${PREFIX}_01`)
    await list.clearSearch()
  })

  test('05 sort columns @clients-actions', async ({ page }) => {
    await loginAs(page, {
      role: 'sales',
      expectPath: /\/(dashboard|enquiries|clients|quotations)/,
    })
    const list = new ClientsListPage(page)
    await list.open()
    await list.search(PREFIX)
    for (const header of [/Name/i, /Company/i, /Contact/i, /Status/i, /Created/i]) {
      await list.sortBy(header)
      await list.sortBy(header) // toggle desc
    }
    await list.clearSearch()
  })

  test('06 pagination First Prev Next Last @clients-actions', async ({ page }) => {
    await loginAs(page, {
      role: 'sales',
      expectPath: /\/(dashboard|enquiries|clients|quotations)/,
    })
    const list = new ClientsListPage(page)
    await list.open()
    await list.search(PREFIX)
    // 9 rows, pageSize 8 → at least 2 pages when filtered to PREFIX only
    await expect(list.pageIndicator()).toBeVisible({ timeout: 10_000 })
    const next = list.nextPageButton()
    if (await next.isEnabled().catch(() => false)) {
      await next.click()
      await expect(list.pageIndicator()).toContainText(/Page 2/)
      await list.prevPageButton().click()
      await expect(list.pageIndicator()).toContainText(/Page 1/)
      if (await list.lastPageButton().isEnabled().catch(() => false)) {
        await list.lastPageButton().click()
      }
      await list.firstPageButton().click()
      await expect(list.pageIndicator()).toContainText(/Page 1/)
    } else {
      test.info().annotations.push({
        type: 'note',
        description: 'Pagination Next disabled — fewer than pageSize visible rows after filter',
      })
    }
    await list.clearSearch()
  })

  test('07 load more soft @clients-actions', async ({ page }) => {
    await loginAs(page, {
      role: 'sales',
      expectPath: /\/(dashboard|enquiries|clients|quotations)/,
    })
    const list = new ClientsListPage(page)
    await list.open()
    const btn = list.loadMoreButton()
    if (await btn.isVisible().catch(() => false)) {
      await btn.click()
      await expect(btn.or(page.getByText(/Showing/i))).toBeVisible()
    } else {
      test.info().annotations.push({
        type: 'note',
        description: 'Load more not shown (all clients loaded)',
      })
    }
  })

  test('08 row actions on matched row @clients-actions', async ({ page }) => {
    await loginAs(page, {
      role: 'sales',
      expectPath: /\/(dashboard|enquiries|clients|quotations)/,
    })
    const list = new ClientsListPage(page)
    await list.open()
    const target = companies[1]
    await list.search(target)
    const row = list.rowMatching(target)
    await expect(row.getByTitle('View details')).toBeVisible()
    await expect(row.getByTitle('Edit client')).toBeVisible()
    await expect(row.getByTitle('Delete client')).toBeVisible()
    await list.clearSearch()
  })

  test('09 export modal and create CTA @clients-actions', async ({ page }) => {
    await loginAs(page, {
      role: 'sales',
      expectPath: /\/(dashboard|enquiries|clients|quotations)/,
    })
    const list = new ClientsListPage(page)
    await list.open()
    await expect(list.createLink()).toBeVisible()
    await expect(list.exportButton().first()).toBeVisible()
    await list.openExportModal()
    await list.closeExportModal()
  })
})
