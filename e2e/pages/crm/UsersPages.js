// @ts-check
import { expect } from '@playwright/test'
import { goToNav } from '../../helpers/nav.js'

export class UsersListPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async open() {
    await goToNav(this.page, 'Users')
    await expect(this.page).toHaveURL(/\/users/)
    await expect(this.page.getByText('Loading users…')).toHaveCount(0, { timeout: 15_000 })
  }

  async openCreate() {
    // Direct navigation avoids flake when the hydrate gate briefly hides the CTA.
    await this.page.goto('/users/new', { waitUntil: 'domcontentloaded' })
    await expect(this.page).toHaveURL(/\/users\/new/)
    await expect(this.page.getByRole('heading', { name: /New user/i })).toBeVisible()
  }
}

export class UserFormPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async fillCreate({ email, name, role = 'sales', password = 'Password1!' }) {
    await this.page.locator('#email').fill(email)
    await this.page.locator('#name').fill(name)
    await this.page.locator('#role').selectOption(role)
    const pw = this.page.locator('#password')
    if (await pw.isVisible().catch(() => false)) {
      await pw.fill(password)
      await this.page.locator('#confirmPassword').fill(password)
    }
  }

  async submitCreate() {
    await this.page.getByRole('button', { name: 'Create user' }).click()
  }

  async submitSave() {
    await this.page.getByRole('button', { name: /Save user/i }).click()
  }
}
