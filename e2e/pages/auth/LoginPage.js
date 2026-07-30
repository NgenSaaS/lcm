// @ts-check
export class LoginPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  /**
   * @param {string} [baseURL] Absolute origin when recording against a specific Host.
   */
  async goto(baseURL) {
    const path = baseURL ? `${String(baseURL).replace(/\/$/, '')}/login` : '/login'
    await this.page.goto(path, { waitUntil: 'domcontentloaded' })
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
