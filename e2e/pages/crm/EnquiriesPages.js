// @ts-check
import { expect } from '@playwright/test'
import { goToNav } from '../../helpers/nav.js'

export class EnquiriesListPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async open() {
    await goToNav(this.page, 'Enquiries')
    await expect(this.page).toHaveURL(/\/enquiries/)
  }

  createLink() {
    return this.page.getByRole('link', { name: 'Create enquiry' })
  }

  async openCreate() {
    await this.createLink().click()
    await expect(this.page).toHaveURL(/\/enquiries\/new/)
  }
}

export class EnquiryFormPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async selectClientByLabel(label) {
    await this.page.locator('#clientId').selectOption({ label })
  }

  async fillCargoDescription(text) {
    await this.page.getByLabel('Description').first().fill(text)
  }

  async submitCreate() {
    await this.page.getByRole('button', { name: 'Create enquiry' }).click()
  }

  async submitSave() {
    await this.page.getByRole('button', { name: /Save enquiry/i }).click()
  }
}
