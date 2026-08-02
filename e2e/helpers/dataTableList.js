// @ts-check
/**
 * Shared DataTable controls for CRM list pages (search / status / sort / pagination / delete).
 */
import { expect } from '@playwright/test'

export class DataTableControls {
  /**
   * @param {import('@playwright/test').Page} page
   * @param {{
   *   statusFilterLabel?: string
   *   deleteTitle?: string | RegExp
   *   deleteHeading?: string | RegExp
   *   viewTitle?: string | RegExp
   *   editTitle?: string | RegExp
   *   deletedToast?: string | RegExp
   *   detailsHeading?: string | RegExp
   * }} [opts]
   */
  constructor(page, opts = {}) {
    this.page = page
    this.statusFilterLabel = opts.statusFilterLabel || 'Status'
    this.deleteTitle = opts.deleteTitle || /^Delete$/i
    this.deleteHeading = opts.deleteHeading || /Delete/i
    this.viewTitle = opts.viewTitle || /View details/i
    this.editTitle = opts.editTitle || /Edit/i
    this.deletedToast = opts.deletedToast || /deleted|Deleted/i
    this.detailsHeading = opts.detailsHeading || /details/i
  }

  searchInput() {
    return this.page
      .getByPlaceholder(/Search all columns/i)
      .or(this.page.getByRole('textbox', { name: /^Search$/i }))
  }

  statusFilter() {
    return this.page
      .locator('label')
      .filter({ hasText: new RegExp(`^${this.statusFilterLabel}$`, 'i') })
      .locator('..')
      .locator('select')
  }

  async search(token) {
    const input = this.searchInput()
    await expect(input).toBeVisible({ timeout: 10_000 })
    await input.fill(token)
  }

  async clearSearch() {
    await this.searchInput().fill('')
  }

  /**
   * @param {string} value empty string = All
   */
  async setStatusFilter(value) {
    const sel = this.statusFilter()
    if (!(await sel.isVisible().catch(() => false))) return false
    await sel.selectOption(value)
    return true
  }

  /**
   * @param {string | RegExp} header
   */
  async sortBy(header) {
    const btn = this.page.locator('thead').getByRole('button', { name: header }).first()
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
   * @param {string | RegExp} [rowText]
   */
  async clickView(rowText) {
    if (rowText) {
      await this.rowMatching(rowText).getByTitle(this.viewTitle).click()
    } else {
      await this.page.getByTitle(this.viewTitle).first().click()
    }
    await expect(this.page.getByRole('heading', { name: this.detailsHeading })).toBeVisible({
      timeout: 15_000,
    })
  }

  /**
   * @param {string | RegExp} [rowText]
   */
  async clickEdit(rowText) {
    if (rowText) {
      await this.rowMatching(rowText).getByTitle(this.editTitle).click()
    } else {
      await this.page.getByTitle(this.editTitle).first().click()
    }
  }

  /**
   * @param {string | RegExp} [rowText]
   */
  async clickDelete(rowText) {
    if (rowText) {
      await this.rowMatching(rowText).getByTitle(this.deleteTitle).click()
    } else {
      await this.page.getByTitle(this.deleteTitle).first().click()
    }
    await expect(this.page.getByRole('heading', { name: this.deleteHeading })).toBeVisible()
  }

  async confirmDeleteDialog() {
    const dialog = this.page.getByRole('dialog').or(this.page.getByRole('alertdialog'))
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
  }

  async cancelDeleteDialog() {
    const dialog = this.page.getByRole('dialog').or(this.page.getByRole('alertdialog'))
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  }

  async closeModal() {
    const dialog = this.page.getByRole('dialog')
    if (await dialog.isVisible().catch(() => false)) {
      await this.page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0, { timeout: 8_000 })
    }
  }

  /**
   * @param {string} token
   */
  async deleteBySearch(token) {
    await this.search(token)
    const row = this.rowMatching(token)
    if (!(await row.isVisible().catch(() => false))) {
      await this.clearSearch()
      return false
    }
    await row.getByTitle(this.deleteTitle).click()
    await this.confirmDeleteDialog()
    await expect(this.page.getByText(this.deletedToast).first())
      .toBeVisible({ timeout: 15_000 })
      .catch(() => {})
    await this.clearSearch()
    return true
  }
}
