// @ts-check
import { expect } from '@playwright/test'
import { goToNav } from '../../helpers/nav.js'
import { assertPdfDownload } from '../../helpers/pdf.js'

export class InvoicesListPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async open() {
    await goToNav(this.page, 'Invoices')
    await expect(this.page).toHaveURL(/\/invoices/)
  }

  async openCreate() {
    await this.page.getByRole('link', { name: 'Create invoice' }).click()
    await expect(this.page).toHaveURL(/\/invoices\/new/)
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
    // App navigates to edit after create (PDF tools / share live there).
    await expect(this.page).toHaveURL(/\/invoices\/[^/]+\/edit$/, { timeout: 20_000 })
  }

  async submitSave() {
    await this.page.getByRole('button', { name: /Save invoice/i }).click()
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
