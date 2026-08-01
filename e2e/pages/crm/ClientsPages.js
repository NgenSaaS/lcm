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

  /**
   * Full client form including logo URL (product uses URL, not file upload).
   * @param {{
   *   clientName: string
   *   companyName: string
   *   email: string
   *   phone?: string
   *   alternatePhone?: string
   *   address?: string
   *   gstTaxId?: string
   *   industry?: string
   *   contactPersonName?: string
   *   contactPersonRole?: string
   *   contactPersonEmail?: string
   *   notes?: string
   *   logoUrl?: string
   *   logoAlt?: string
   *   countryLabel?: RegExp | string
   *   stateLabel?: RegExp | string
   *   city?: string
   * }} data
   */
  async fillFull(data) {
    await this.fillMinimal({
      clientName: data.clientName,
      companyName: data.companyName,
      email: data.email,
      phone: data.phone || '+91-98765-43210',
    })
    if (data.alternatePhone) {
      await this.page.locator('#alternatePhone').fill(data.alternatePhone)
    }
    const logoUrl =
      data.logoUrl ||
      `https://api.dicebear.com/7.x/shapes/svg?seed=${encodeURIComponent(data.companyName)}`
    await this.page.locator('#logoUrl').fill(logoUrl)
    await this.page.locator('#logoAlt').fill(data.logoAlt || `${data.companyName} logo`)
    await expect(this.page.locator(`img[src="${logoUrl}"]`)).toBeVisible({ timeout: 10_000 })

    const country = this.page.locator('#country')
    if (await country.isVisible().catch(() => false)) {
      const countryLabel = data.countryLabel || /India/i
      await country.selectOption({ label: countryLabel }).catch(async () => {
        await country.selectOption({ value: 'IN' }).catch(() => {})
      })
    }
    const state = this.page.locator('#state')
    if (await state.isEnabled().catch(() => false)) {
      const stateLabel = data.stateLabel || /Karnataka/i
      await state.selectOption({ label: stateLabel }).catch(async () => {
        const opt = state.locator('option').nth(1)
        const val = await opt.getAttribute('value')
        if (val) await state.selectOption(val)
      })
    }
    const city = this.page.locator('#city')
    if (await city.isVisible().catch(() => false)) {
      await city.fill(data.city || 'Bengaluru')
    }
    if (data.address) await this.page.locator('#address').fill(data.address)
    if (data.gstTaxId) await this.page.locator('#gstTaxId').fill(data.gstTaxId)
    if (data.industry) await this.page.locator('#industry').fill(data.industry)
    if (data.contactPersonName) {
      await this.page.locator('#contactPersonName').fill(data.contactPersonName)
    }
    if (data.contactPersonRole) {
      await this.page.locator('#contactPersonRole').fill(data.contactPersonRole)
    }
    if (data.contactPersonEmail) {
      await this.page.locator('#contactPersonEmail').fill(data.contactPersonEmail)
    }
    await this.page.locator('#status').selectOption('Active').catch(() => {})
    if (data.notes) await this.page.locator('#notes').fill(data.notes)
  }

  async submitCreate() {
    await this.page.getByRole('button', { name: 'Create client' }).click()
  }

  async submitSave() {
    await this.page.getByRole('button', { name: /Save changes/i }).click()
  }
}
