// @ts-check
import { expect } from '@playwright/test'
import { goToNav } from '../../helpers/nav.js'
import { DataTableControls } from '../../helpers/dataTableList.js'

export class QuotationsListPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
    this.table = new DataTableControls(page, {
      deleteTitle: /Delete quotation/i,
      deleteHeading: /Delete quotation/i,
      editTitle: /Edit quotation/i,
      viewTitle: /View details/i,
      detailsHeading: /Quotation details/i,
      deletedToast: /Deleted/i,
    })
  }

  async open() {
    await goToNav(this.page, 'Quotations')
    await expect(this.page).toHaveURL(/\/quotations(?!\/)/)
  }

  createLink() {
    return this.page.getByRole('link', { name: 'Create quotation' })
  }

  async openCreate() {
    await this.createLink().click()
    await expect(this.page).toHaveURL(/\/quotations\/new/)
  }

  async deleteBySearch(token) {
    await this.open()
    return this.table.deleteBySearch(token)
  }
}

export class QuotationFormPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  /**
   * @param {string} label
   * @param {{ email?: string }} [opts]
   */
  async selectClientByLabel(label, opts = {}) {
    const input = this.page.locator('#clientId')
    await input.click()
    await input.fill('')
    const needle = opts.email || label
    await input.fill(needle)
    const opt = this.page.locator('[role="listbox"] button').filter({ hasText: needle })
    await expect(opt.first()).toBeVisible({ timeout: 15_000 })
    await opt.first().click()
  }

  async selectEnquiryByLabel(label) {
    const input = this.page.locator('#enquiryId')
    await input.click()
    await input.fill('')
    await input.fill(String(label))
    await this.page
      .locator('[role="listbox"] button')
      .filter({ hasText: String(label) })
      .first()
      .click()
  }

  async confirmL1PriceSelection() {
    const dialog = this.page.getByRole('dialog').filter({ hasText: /Select prices for quotation/i })
    await expect(dialog).toBeVisible({ timeout: 20_000 })
    const lowestBadges = dialog.getByText(/#1 lowest/i)
    const badgeCount = await lowestBadges.count()
    expect(badgeCount, 'expected #1 lowest badge on priced lines').toBeGreaterThan(0)
    const selected = dialog.getByText(/^Selected$/i)
    await expect(selected.first()).toBeVisible()
    await dialog.getByRole('button', { name: /Add selected prices to quotation/i }).click()
    await expect(dialog).toBeHidden({ timeout: 15_000 })
  }

  async setStatus(status) {
    await this.page.locator('#status').selectOption(status)
  }

  async fillFirstItem(name, price = '100') {
    await this.page.getByLabel('Item name').first().fill(name)
    await this.page.getByLabel('Price').first().fill(String(price))
  }

  async submitCreate() {
    await this.page.getByRole('button', { name: 'Create quotation' }).click()
  }

  async submitSave() {
    await this.page.getByRole('button', { name: /Save quotation/i }).click()
  }

  async submitExpectStay() {
    const url = this.page.url()
    await this.submitCreate()
    await expect(this.page).toHaveURL(url, { timeout: 5_000 })
  }

  async expectFieldError(message) {
    await expect(this.page.getByText(message).first()).toBeVisible({ timeout: 8_000 })
  }

  async reset() {
    await this.page.getByRole('button', { name: 'Reset', exact: true }).click()
  }

  async backToList() {
    await this.page.getByRole('button', { name: 'Back to list', exact: true }).click()
    await expect(this.page).toHaveURL(/\/quotations(?!\/)/)
  }
}
