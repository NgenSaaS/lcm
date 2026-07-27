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

  async selectClientByLabel(label) {
    const input = this.page.locator('#clientId')
    await input.click()
    await input.fill(label)
    await this.page.locator('[role="listbox"] button').filter({ hasText: label }).first().click()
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
