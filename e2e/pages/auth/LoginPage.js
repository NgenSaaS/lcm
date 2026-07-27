// @ts-check
export class LoginPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async goto() {
    await this.page.goto('/login', { waitUntil: 'domcontentloaded' })
  }

  email() {
    return this.page.getByLabel('Email address')
  }

  password() {
    return this.page.getByLabel(/^Password/i)
  }

  submit() {
    return this.page.getByRole('button', { name: 'Sign in' })
  }

  async signIn(email, password) {
    await this.email().fill(email)
    await this.password().fill(password)
    await this.submit().click()
  }
}
