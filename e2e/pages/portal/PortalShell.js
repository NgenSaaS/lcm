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
    await expect(this.page.getByRole('heading', { name: /Enquir/i }).first()).toBeVisible({
      timeout: 15_000,
    })
  }

  async goQuotations() {
    await this.page.goto('/portal/quotations')
    await expect(this.page.getByRole('heading', { name: /Quotation/i }).first()).toBeVisible({
      timeout: 20_000,
    })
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
