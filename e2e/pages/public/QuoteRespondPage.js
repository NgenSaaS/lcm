// @ts-check
import { expect } from '@playwright/test'

export class QuoteRespondPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  /**
   * @param {string} id
   * @param {string} [token]
   * @param {'accept'|'reject'} [action]
   */
  async goto(id, token, action) {
    const params = new URLSearchParams()
    if (token) params.set('token', token)
    if (action) params.set('action', action)
    const q = params.toString() ? `?${params}` : ''
    await this.page.goto(`/respond/quotation/${id}${q}`)
  }

  async expectLoaded() {
    await expect(
      this.page.getByRole('heading', { name: /Quotation|Respond|Accept|Decline/i }).first(),
    ).toBeVisible({ timeout: 20_000 })
  }

  /**
   * Product accept path: public SPA respond with token (not in-portal).
   * @param {{ id: string, token: string, action?: 'accept'|'reject' }} opts
   */
  async acceptQuotationPublic(opts) {
    const action = opts.action || 'accept'
    await this.goto(opts.id, opts.token, action)
    await this.expectLoaded()
    if (action === 'accept') {
      await expect(this.page.getByText(/quotation accepted/i)).toBeVisible({ timeout: 30_000 })
    } else {
      await expect(this.page.getByText(/quotation declined/i)).toBeVisible({ timeout: 30_000 })
    }
  }
}
