// @ts-check
import { expect } from '@playwright/test'
import { goToNav } from '../../helpers/nav.js'
import { assertPdfDownload } from '../../helpers/pdf.js'
import { DataTableControls } from '../../helpers/dataTableList.js'

export class InvoicesListPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
    this.table = new DataTableControls(page, {
      deleteTitle: /Delete invoice/i,
      deleteHeading: /Delete invoice/i,
      editTitle: /Edit invoice/i,
      viewTitle: /View details/i,
      detailsHeading: /Invoice details/i,
      deletedToast: /Deleted/i,
    })
  }

  async open() {
    await goToNav(this.page, 'Invoices')
    await expect(this.page).toHaveURL(/\/invoices(?!\/)/)
  }

  createLink() {
    return this.page.getByRole('link', { name: 'Create invoice' })
  }

  async openCreate() {
    await this.createLink().click()
    await expect(this.page).toHaveURL(/\/invoices\/new/)
  }

  async deleteBySearch(token) {
    await this.open()
    return this.table.deleteBySearch(token)
  }
}

export class InvoiceFormPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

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

  async selectQuoteByLabel(label) {
    const input = this.page.locator('#quoteId')
    await input.click()
    await input.fill(String(label))
    await this.page.locator('[role="listbox"] button').filter({ hasText: String(label) }).first().click()
  }

  async fillBillingAddress(text) {
    await this.page.getByLabel('Billing address').fill(text)
  }

  async fillFirstItem(name, price = '50') {
    await this.page.locator('#in-0').fill(name)
    await this.page.locator('#ip-0').fill(String(price))
  }

  async submitCreate() {
    await this.page.getByRole('button', { name: 'Create invoice' }).click()
    await expect(this.page).toHaveURL(/\/invoices\/[^/]+\/edit$/, { timeout: 20_000 })
  }

  async submitSave() {
    await this.page.getByRole('button', { name: /Save invoice/i }).click()
  }

  async submitExpectStay() {
    const url = this.page.url()
    await this.page.getByRole('button', { name: 'Create invoice' }).click()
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
    await expect(this.page).toHaveURL(/\/invoices(?!\/)/)
  }

  async downloadInvoicePdf() {
    return assertPdfDownload(this.page, async () => {
      await this.page.getByRole('button', { name: 'Invoice PDF' }).click()
    })
  }

  async downloadBlPdf() {
    return assertPdfDownload(this.page, async () => {
      await this.page.getByRole('button', { name: 'BL / MTD PDF' }).click()
    })
  }
}
