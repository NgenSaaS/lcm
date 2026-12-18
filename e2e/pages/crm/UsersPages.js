// @ts-check
import { expect } from '@playwright/test'
import { goToNav } from '../../helpers/nav.js'
import { DataTableControls } from '../../helpers/dataTableList.js'

export class UsersListPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
    this.table = new DataTableControls(page, {
      deleteTitle: /Delete/i,
      deleteHeading: /Delete user\?/i,
      editTitle: /Edit/i,
      viewTitle: /View/i,
      detailsHeading: /User details/i,
      deletedToast: /User removed|deleted|Deleted/i,
    })
  }

  async open() {
    await goToNav(this.page, 'Users')
    await expect(this.page).toHaveURL(/\/users/)
    await expect(this.page.getByText('Loading users…')).toHaveCount(0, { timeout: 15_000 })
  }

  async openCreate() {
    await this.page.goto('/users/new', { waitUntil: 'domcontentloaded' })
    await expect(this.page).toHaveURL(/\/users\/new/)
    await expect(this.page.getByRole('heading', { name: /New user/i })).toBeVisible()
  }

  createLink() {
    return this.page.getByRole('link', { name: /Create app user/i })
  }

  async deleteBySearch(token) {
    await this.open()
    return this.table.deleteBySearch(token)
  }
}

export class UserFormPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async fillCreate({ email, name, role = 'sales', password = 'Password1!Strong' }) {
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

  async submitExpectStay() {
    const url = this.page.url()
    await this.submitCreate()
    await expect(this.page).toHaveURL(url, { timeout: 5_000 })
  }

  async expectFieldError(message) {
    await expect(this.page.getByText(message).first()).toBeVisible({ timeout: 8_000 })
  }
}
