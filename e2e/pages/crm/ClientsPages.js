// @ts-check
import { expect } from '@playwright/test'
import { goToNav } from '../../helpers/nav.js'

export class ClientsListPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async open() {
    await goToNav(this.page, 'Clients')
    await expect(this.page).toHaveURL(/\/clients/)
  }

  createLink() {
    return this.page.getByRole('link', { name: 'Create client' })
  }

  exportButton() {
    return this.page.getByTestId('list-export').or(this.page.getByRole('button', { name: 'Export', exact: true }))
  }

  async openCreate() {
    await this.createLink().click()
    await expect(this.page).toHaveURL(/\/clients\/new/)
  }

  async openExportModal() {
    await this.exportButton().first().click()
    await expect(this.page.getByRole('heading', { name: /Export Clients/i })).toBeVisible()
  }
}

export class ClientFormPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async fillMinimal({ clientName, companyName, email, phone }) {
    await this.page.getByLabel('Client name').fill(clientName)
    if (companyName) await this.page.getByLabel('Company name').fill(companyName)
    await this.page.getByLabel('Email (portal login)').fill(email)
    await this.page.getByLabel(/^Phone/i).first().fill(phone || '+1-555-0100')
  }

  async submitCreate() {
    await this.page.getByRole('button', { name: 'Create client' }).click()
  }

  async submitSave() {
    await this.page.getByRole('button', { name: /Save changes/i }).click()
  }
}
