// @ts-check
import { expect } from '@playwright/test'
import { goToNav } from '../../helpers/nav.js'

export class ReportsPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async open() {
    await goToNav(this.page, 'Reports')
    await expect(this.page).toHaveURL(/\/reports/)
  }
}

export class ShipmentsListPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async open() {
    await goToNav(this.page, 'Shipments')
    await expect(this.page).toHaveURL(/\/shipments/)
  }
}

export class EmailTemplatesPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async open() {
    await goToNav(this.page, 'Email templates')
    await expect(this.page).toHaveURL(/\/email-templates/)
  }
}

export class SettingsPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async open() {
    await goToNav(this.page, 'Settings')
    await expect(this.page).toHaveURL(/\/settings/)
  }
}

export class BulkImportPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async openUpload() {
    await goToNav(this.page, 'Bulk import')
    await expect(this.page).toHaveURL(/\/import\/upload/)
  }

  async openJobs() {
    await goToNav(this.page, 'Import jobs')
    await expect(this.page).toHaveURL(/\/import\/jobs/)
  }
}
