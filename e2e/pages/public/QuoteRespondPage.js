// @ts-check
import { expect } from '@playwright/test'

export class QuoteRespondPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async goto(id, token) {
    const q = token ? `?token=${encodeURIComponent(token)}` : ''
    await this.page.goto(`/respond/quotation/${id}${q}`)
  }

  async expectLoaded() {
    await expect(
      this.page.getByRole('heading', { name: /Quotation|Respond|Accept|Decline/i }).first(),
    ).toBeVisible({ timeout: 20_000 })
  }
}
