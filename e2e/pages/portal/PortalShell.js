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
}
