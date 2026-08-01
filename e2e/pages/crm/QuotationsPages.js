// @ts-check
import { expect } from '@playwright/test'
import { goToNav } from '../../helpers/nav.js'

export class QuotationsListPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async open() {
    await goToNav(this.page, 'Quotations')
    await expect(this.page).toHaveURL(/\/quotations/)
  }

  async openCreate() {
    await this.page.getByRole('link', { name: 'Create quotation' }).click()
    await expect(this.page).toHaveURL(/\/quotations\/new/)
  }
}

export class QuotationFormPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  /**
   * @param {string} label Company or display label; prefer unique email substring when provided via opts.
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

  /** Confirm L1 (#1 lowest) pre-selection in EnquiryPriceSelectionModal. */
  async confirmL1PriceSelection() {
    const dialog = this.page.getByRole('dialog').filter({ hasText: /Select prices for quotation/i })
    await expect(dialog).toBeVisible({ timeout: 20_000 })
    const lowestBadges = dialog.getByText(/#1 lowest/i)
    const badgeCount = await lowestBadges.count()
    expect(badgeCount, 'expected #1 lowest badge on priced lines').toBeGreaterThan(0)
    // Defaults should already select the lowest; assert Selected appears on checked rows.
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
}
