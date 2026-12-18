// @ts-check
import { expect } from '@playwright/test'

export class PlatformPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async goto() {
    await this.page.goto('/platform', { waitUntil: 'domcontentloaded' })
    await expect(this.page.getByRole('heading', { name: /Tenants/i })).toBeVisible({
      timeout: 20_000,
    })
  }

  newTenantButton() {
    return this.page.getByRole('button', { name: 'New tenant' })
  }

  async openCreateModal() {
    await this.newTenantButton().click()
    await expect(this.page.getByRole('dialog')).toBeVisible()
  }
}
