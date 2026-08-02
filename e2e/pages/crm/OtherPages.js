// @ts-check
import { expect } from '@playwright/test'
import { goToNav } from '../../helpers/nav.js'
import { DataTableControls } from '../../helpers/dataTableList.js'

export class ReportsPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async open() {
    await goToNav(this.page, 'Reports')
    await expect(this.page).toHaveURL(/\/reports/)
    await expect(this.page.getByRole('heading', { name: /Management reports/i })).toBeVisible({
      timeout: 20_000,
    })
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
    await expect(this.page.getByRole('heading', { name: /Email templates/i })).toBeVisible()
  }

  newTemplateButton() {
    return this.page.getByRole('button', { name: /New template/i })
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

export class DashboardPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async open() {
    await goToNav(this.page, 'Dashboard')
    await expect(this.page).toHaveURL(/\/dashboard/)
    await expect(this.page.getByRole('heading', { name: /Dashboard/i })).toBeVisible({
      timeout: 20_000,
    })
  }
}

export class HelpPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async open() {
    await goToNav(this.page, 'Help')
    await expect(this.page).toHaveURL(/\/help/)
    await expect(this.page.getByRole('heading', { name: /User manual|help/i })).toBeVisible({
      timeout: 15_000,
    })
  }
}

export class CustomsPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
    this.table = new DataTableControls(page, {
      viewTitle: /View job/i,
      detailsHeading: /./,
    })
  }

  async open() {
    await goToNav(this.page, 'Customs')
    await expect(this.page).toHaveURL(/\/customs/)
  }

  newJobButton() {
    return this.page.getByRole('button', { name: /New job/i })
  }
}

export class CompliancePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async open() {
    await goToNav(this.page, 'Compliance')
    await expect(this.page).toHaveURL(/\/compliance/)
    await expect(this.page.getByRole('heading', { name: /Compliance/i })).toBeVisible({
      timeout: 15_000,
    })
  }
}

export class AccountingPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async open() {
    await goToNav(this.page, 'Accounting sync')
    await expect(this.page).toHaveURL(/\/accounting/)
  }
}

export class SecurityPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async open() {
    await goToNav(this.page, 'Security')
    await expect(this.page).toHaveURL(/\/security/)
    await expect(this.page.getByRole('heading', { name: /Security/i })).toBeVisible({
      timeout: 15_000,
    })
  }
}

export class AuditLogsPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
    this.table = new DataTableControls(page)
  }

  async open() {
    await goToNav(this.page, 'Audit logs')
    await expect(this.page).toHaveURL(/\/audit-logs/)
    await expect(this.page.getByRole('heading', { name: /Audit logs/i })).toBeVisible({
      timeout: 15_000,
    })
  }
}
