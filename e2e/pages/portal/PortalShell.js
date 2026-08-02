// @ts-check
import { expect } from '@playwright/test'

export class PortalShell {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async expectPortal() {
    await expect(this.page).toHaveURL(/\/portal/, { timeout: 20_000 })
  }

  async goEnquiries() {
    await this.page.goto('/portal/enquiries')
    await expect(this.page.getByRole('heading', { name: /enquir/i }).first()).toBeVisible({
      timeout: 15_000,
    })
  }

  async goQuotations() {
    await this.page.goto('/portal/quotations')
    await expect(this.page.getByRole('heading', { name: /quotation/i }).first()).toBeVisible({
      timeout: 20_000,
    })
  }

  async goInvoices() {
    await this.page.goto('/portal/invoices')
    await expect(this.page.getByRole('heading', { name: /invoice/i }).first()).toBeVisible({
      timeout: 20_000,
    })
  }

  async goShipments() {
    await this.page.goto('/portal/shipments')
    await expect(this.page.getByRole('heading', { name: /shipment/i }).first()).toBeVisible({
      timeout: 20_000,
    })
  }

  async goReports() {
    await this.page.goto('/portal/reports')
    await expect(this.page.getByRole('heading', { name: /report/i }).first()).toBeVisible({
      timeout: 20_000,
    })
  }

  async goHelp() {
    await this.page.goto('/portal/help')
    await expect(this.page.getByRole('heading', { name: /help/i }).first()).toBeVisible({
      timeout: 15_000,
    })
  }

  /**
   * Click the first row "view" action (title="View …") or first data-row link.
   * @returns {Promise<boolean>} true if a row was opened
   */
  async openFirstDataRow() {
    const viewBtn = this.page.locator('button[title^="View"], a[title^="View"]').first()
    if (await viewBtn.count()) {
      await viewBtn.click()
      return true
    }
    const row = this.page.locator('table tbody tr').first()
    if (await row.count()) {
      await row.click()
      return true
    }
    return false
  }

  /**
   * @param {RegExp} re
   */
  async expectDetailHeading(re) {
    await expect(this.page.getByRole('heading', { name: re }).first()).toBeVisible({
      timeout: 20_000,
    })
  }

  /** @returns {import('@playwright/test').Locator} */
  payInvoiceButton() {
    return this.page.getByRole('button', { name: /Pay invoice/i })
  }

  /** @returns {import('@playwright/test').Locator} */
  invoicePdfButton() {
    return this.page.getByRole('button', { name: /Invoice PDF/i })
  }

  /** @returns {import('@playwright/test').Locator} */
  exportCsvButton() {
    return this.page.getByRole('button', { name: /Export CSV/i })
  }

  /**
   * First login may force password change.
   * @param {string} currentPassword
   * @param {string} newPassword
   */
  async completeForcedPasswordChangeIfNeeded(currentPassword, newPassword) {
    if (!this.page.url().includes('change-password')) return false
    await this.page.locator('#current').fill(currentPassword)
    await this.page.locator('#new').fill(newPassword)
    await this.page.locator('#confirm').fill(newPassword)
    const respPromise = this.page.waitForResponse(
      (r) => r.url().includes('/api/auth/change-password') && r.request().method() === 'POST',
      { timeout: 20_000 },
    )
    await this.page.getByRole('button', { name: /Update password/i }).click()
    const resp = await respPromise.catch(() => null)
    if (resp && !resp.ok()) {
      const body = await resp.text().catch(() => '')
      throw new Error(`change-password failed (${resp.status()}): ${body.slice(0, 200)}`)
    }
    await expect(this.page).toHaveURL(/\/portal\/(?!change-password)/, { timeout: 30_000 })
    return true
  }
}
