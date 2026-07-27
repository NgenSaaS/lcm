// @ts-check
export class AppChrome {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  themeQuickSwitch() {
    return this.page.getByTestId('theme-quick-switch')
  }

  async openThemeMenuIfPresent() {
    const el = this.themeQuickSwitch()
    if (await el.isVisible({ timeout: 1000 }).catch(() => false)) {
      await el.click()
      return true
    }
    return false
  }
}
