// @ts-check
import { expect } from '@playwright/test'
import { goToNav } from '../../helpers/nav.js'

export class ClientsListPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async open() {
    await goToNav(this.page, 'Clients')
    await expect(this.page).toHaveURL(/\/clients(?!\/)/)
    await this.waitLoaded()
  }

  async waitLoaded() {
    await expect(
      this.page.getByText('Loading…').or(this.page.getByText('Loading directory')),
    )
      .toHaveCount(0, { timeout: 20_000 })
      .catch(() => {})
  }

  createLink() {
    return this.page.getByRole('link', { name: 'Create client' })
  }

  exportButton() {
    return this.page
      .getByTestId('list-export')
      .or(this.page.getByRole('button', { name: 'Export', exact: true }))
  }

  searchInput() {
    return this.page.getByPlaceholder(/Search all columns/i)
  }

  statusFilter() {
    return this.page.locator('label').filter({ hasText: /^Status$/i }).locator('..').locator('select')
  }

  async openCreate() {
    await this.createLink().click()
    await expect(this.page).toHaveURL(/\/clients\/new/)
  }

  async openExportModal() {
    await this.exportButton().first().click()
    await expect(this.page.getByRole('heading', { name: /Export Clients/i })).toBeVisible()
  }

  async closeExportModal() {
    const dialog = this.page.getByRole('dialog')
    if (await dialog.isVisible().catch(() => false)) {
      await this.page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0, { timeout: 8_000 })
    }
  }

  /**
   * @param {string} token
   */
  async search(token) {
    const input = this.searchInput()
    await expect(input).toBeVisible({ timeout: 10_000 })
    await input.fill(token)
  }

  async clearSearch() {
    await this.searchInput().fill('')
  }

  /**
   * @param {'' | 'Active' | 'Inactive'} value
   */
  async setStatusFilter(value) {
    const sel = this.statusFilter()
    await expect(sel).toBeVisible({ timeout: 10_000 })
    await sel.selectOption(value)
  }

  /**
   * @param {string | RegExp} header
   */
  async sortBy(header) {
    const btn = this.page.getByRole('button', { name: header }).first()
    await expect(btn).toBeVisible({ timeout: 10_000 })
    await btn.click()
  }

  pageIndicator() {
    return this.page.getByText(/Page \d+ of \d+/)
  }

  firstPageButton() {
    return this.page.getByRole('button', { name: 'First', exact: true })
  }

  prevPageButton() {
    return this.page.getByRole('button', { name: 'Prev', exact: true })
  }

  nextPageButton() {
    return this.page.getByRole('button', { name: 'Next', exact: true })
  }

  lastPageButton() {
    return this.page.getByRole('button', { name: 'Last', exact: true })
  }

  loadMoreButton() {
    return this.page.getByRole('button', { name: /Load more/i })
  }

  emptyFilterMessage() {
    return this.page.getByText('No rows match your filters.')
  }

  /**
   * @param {string | RegExp} text
   */
  rowMatching(text) {
    return this.page.locator('tbody tr').filter({ hasText: text }).first()
  }

  /**
   * @param {string | RegExp} text
   */
  async expectRowVisible(text) {
    await expect(this.page.getByText(text).first()).toBeVisible({ timeout: 20_000 })
  }

  /**
   * @param {string} token unique company/email fragment
   */
  async openBySearch(token) {
    await this.search(token)
    await this.expectRowVisible(token)
  }

  /**
   * @param {string | RegExp} [rowText]
   */
  async clickView(rowText) {
    if (rowText) {
      await this.rowMatching(rowText).getByTitle('View details').click()
    } else {
      await this.page.getByTitle('View details').first().click()
    }
    await expect(this.page.getByRole('heading', { name: 'Client details' })).toBeVisible()
  }

  /**
   * @param {string | RegExp} [rowText]
   */
  async clickEdit(rowText) {
    if (rowText) {
      await this.rowMatching(rowText).getByTitle('Edit client').click()
    } else {
      await this.page.getByTitle('Edit client').first().click()
    }
    await expect(this.page).toHaveURL(/\/clients\/.+\/edit/)
  }

  /**
   * @param {string | RegExp} [rowText]
   */
  async clickDelete(rowText) {
    if (rowText) {
      await this.rowMatching(rowText).getByTitle('Delete client').click()
    } else {
      await this.page.getByTitle('Delete client').first().click()
    }
    await expect(this.page.getByRole('heading', { name: /Delete client/i })).toBeVisible()
  }

  async confirmDeleteDialog() {
    await this.page.getByRole('button', { name: 'Delete', exact: true }).click()
  }

  async cancelDeleteDialog() {
    await this.page.getByRole('button', { name: 'Cancel', exact: true }).click()
  }

  async closeDetailsModal() {
    const dialog = this.page.getByRole('dialog')
    if (await dialog.isVisible().catch(() => false)) {
      await this.page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0, { timeout: 8_000 })
    }
  }

  /**
   * Delete a client found by search token (best-effort cleanup).
   * @param {string} token
   */
  async deleteBySearch(token) {
    await this.open()
    await this.search(token)
    const row = this.rowMatching(token)
    if (!(await row.isVisible().catch(() => false))) return false
    await row.getByTitle('Delete client').click()
    await this.confirmDeleteDialog()
    await expect(this.page.getByText(/Client deleted/i).first())
      .toBeVisible({ timeout: 15_000 })
      .catch(() => {})
    return true
  }
}

export class ClientFormPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async fillMinimal({ clientName, companyName, email, phone }) {
    await this.page.getByLabel('Client name').fill(clientName)
    if (companyName) await this.page.getByLabel('Company name').fill(companyName)
    await this.page.getByLabel('Email (portal login)').fill(email)
    await this.page.getByLabel(/^Phone/i).first().fill(phone || '+1-555-0100')
    // Empty country string breaks clients.country_code FK on API create — set a valid code.
    const country = this.page.locator('#country')
    if (await country.isVisible().catch(() => false)) {
      const val = await country.inputValue().catch(() => '')
      if (!val) {
        await country.selectOption({ value: 'IN' }).catch(async () => {
          await country.selectOption({ label: /India/i }).catch(() => {})
        })
      }
    }
  }

  /**
   * Full client form including logo URL (product uses URL, not file upload).
   * @param {{
   *   clientName: string
   *   companyName: string
   *   email: string
   *   phone?: string
   *   alternatePhone?: string
   *   address?: string
   *   gstTaxId?: string
   *   iecCode?: string
   *   industry?: string
   *   contactPersonName?: string
   *   contactPersonRole?: string
   *   contactPersonEmail?: string
   *   notes?: string
   *   logoUrl?: string
   *   logoAlt?: string
   *   countryLabel?: RegExp | string
   *   stateLabel?: RegExp | string
   *   city?: string
   *   status?: 'Active' | 'Inactive'
   * }} data
   */
  async fillFull(data) {
    await this.fillMinimal({
      clientName: data.clientName,
      companyName: data.companyName,
      email: data.email,
      phone: data.phone || '+91-98765-43210',
    })
    if (data.alternatePhone) {
      await this.page.locator('#alternatePhone').fill(data.alternatePhone)
    }
    const logoUrl =
      data.logoUrl ||
      `https://api.dicebear.com/7.x/shapes/svg?seed=${encodeURIComponent(data.companyName)}`
    await this.page.locator('#logoUrl').fill(logoUrl)
    await this.page.locator('#logoAlt').fill(data.logoAlt || `${data.companyName} logo`)
    await expect(this.page.locator(`img[src="${logoUrl}"]`)).toBeVisible({ timeout: 10_000 })

    const country = this.page.locator('#country')
    if (await country.isVisible().catch(() => false)) {
      const countryLabel = data.countryLabel || /India/i
      await country.selectOption({ label: countryLabel }).catch(async () => {
        await country.selectOption({ value: 'IN' }).catch(() => {})
      })
    }
    const state = this.page.locator('#state')
    if (await state.isEnabled().catch(() => false)) {
      const stateLabel = data.stateLabel || /Karnataka/i
      await state.selectOption({ label: stateLabel }).catch(async () => {
        const opt = state.locator('option').nth(1)
        const val = await opt.getAttribute('value')
        if (val) await state.selectOption(val)
      })
    }
    const city = this.page.locator('#city')
    if (await city.isVisible().catch(() => false)) {
      await city.fill(data.city || 'Bengaluru')
    }
    if (data.address) await this.page.locator('#address').fill(data.address)
    if (data.gstTaxId) await this.page.locator('#gstTaxId').fill(data.gstTaxId)
    if (data.iecCode) await this.page.locator('#iecCode').fill(data.iecCode)
    if (data.industry) await this.page.locator('#industry').fill(data.industry)
    if (data.contactPersonName) {
      await this.page.locator('#contactPersonName').fill(data.contactPersonName)
    }
    if (data.contactPersonRole) {
      await this.page.locator('#contactPersonRole').fill(data.contactPersonRole)
    }
    if (data.contactPersonEmail) {
      await this.page.locator('#contactPersonEmail').fill(data.contactPersonEmail)
    }
    await this.page
      .locator('#status')
      .selectOption(data.status || 'Active')
      .catch(() => {})
    if (data.notes) await this.page.locator('#notes').fill(data.notes)
  }

  async submitCreate() {
    await this.page.getByRole('button', { name: 'Create client' }).click()
  }

  async submitSave() {
    await this.page.getByRole('button', { name: /Save changes/i }).click()
  }

  /** Submit create/save and expect to remain on the form (validation blocked). */
  async submitExpectStay(create = true) {
    const urlBefore = this.page.url()
    if (create) await this.submitCreate()
    else await this.submitSave()
    await expect(this.page).toHaveURL(urlBefore, { timeout: 5_000 })
  }

  /**
   * @param {string | RegExp} message
   */
  async expectFieldError(message) {
    await expect(this.page.getByText(message).first()).toBeVisible({ timeout: 8_000 })
  }

  async reset() {
    await this.page.getByRole('button', { name: 'Reset', exact: true }).click()
  }

  async backToList() {
    await this.page.getByRole('button', { name: 'Back to list', exact: true }).click()
    await expect(this.page).toHaveURL(/\/clients(?!\/)/)
  }

  gstHint() {
    return this.page.getByText(/GSTIN/i)
  }

  iecHint() {
    return this.page.getByText(/IEC/i)
  }
}
