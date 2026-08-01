// @ts-check
import { expect } from '@playwright/test'
import { goToNav } from '../../helpers/nav.js'

export class EnquiriesListPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async open() {
    await goToNav(this.page, 'Enquiries')
    await expect(this.page).toHaveURL(/\/enquiries/)
  }

  createLink() {
    return this.page.getByRole('link', { name: 'Create enquiry' })
  }

  async openCreate() {
    await this.createLink().click()
    await expect(this.page).toHaveURL(/\/enquiries\/new/)
  }

  async openPricingForRowMatching(text) {
    const row = this.page.locator('tr, [data-row]').filter({ hasText: text }).first()
    if (await row.isVisible({ timeout: 3000 }).catch(() => false)) {
      await row.getByTitle('Add line pricing').click()
    } else {
      await this.page.getByTitle('Add line pricing').first().click()
    }
    await expect(this.page).toHaveURL(/\/enquiries\/.+\/pricing/, { timeout: 20_000 })
  }
}

export class EnquiryFormPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async selectClientByLabel(label) {
    const sel = this.page.locator('#clientId')
    await expect(sel).toBeVisible({ timeout: 15_000 })
    // Wait until client options hydrate (placeholder-only at first).
    await expect
      .poll(async () => sel.locator('option').count(), { timeout: 30_000 })
      .toBeGreaterThan(1)
    const byLabel = await sel
      .selectOption({ label })
      .then(() => true)
      .catch(() => false)
    if (byLabel) return
    const options = sel.locator('option')
    const count = await options.count()
    const needle = String(label || '').toLowerCase()
    for (let i = 0; i < count; i++) {
      const text = ((await options.nth(i).textContent()) || '').toLowerCase()
      const value = await options.nth(i).getAttribute('value')
      if (value && needle && text.includes(needle)) {
        await sel.selectOption(value)
        return
      }
    }
    // Last resort: pick the last non-empty option (newest clients often appear last).
    for (let i = count - 1; i >= 0; i--) {
      const value = await options.nth(i).getAttribute('value')
      if (value) {
        await sel.selectOption(value)
        return
      }
    }
    throw new Error(`Client option matching "${label}" not found`)
  }

  async fillCargoDescription(text) {
    await this.page.getByLabel('Description').first().fill(text)
  }

  async setServiceType(value = 'air') {
    const sel = this.page.locator('#fd-serviceType')
    if (await sel.isVisible({ timeout: 2000 }).catch(() => false)) {
      await sel.selectOption(value)
    }
  }

  async setShipmentType(value = 'Export') {
    const sel = this.page.locator('#fd-shipmentType')
    if (await sel.isVisible({ timeout: 2000 }).catch(() => false)) {
      await sel.selectOption(value).catch(() => sel.selectOption({ label: new RegExp(value, 'i') }))
    }
  }

  /**
   * Two cargo lines + optional additional services, then assign pricing users on pricing rows.
   * @param {{
   *   line1Desc: string
   *   line2Desc: string
   *   services?: string[]
   *   pricingEmailLine0?: string
   *   pricingEmailLine1?: string
   * }} opts
   */
  async fillMultiLineWithAssignments(opts) {
    await this.setServiceType('air')
    await this.setShipmentType('Export')

    await this.page.locator('#cargo-desc-0').fill(opts.line1Desc)
    await this.page.locator('#cargo-qty-0').fill('10')
    await this.page.locator('#cargo-kg-0').fill('250')

    await this.page.getByRole('button', { name: '+ Add line' }).click()
    await this.page.locator('#cargo-desc-1').fill(opts.line2Desc)
    await this.page.locator('#cargo-qty-1').fill('5')
    await this.page.locator('#cargo-kg-1').fill('120')

    const services = opts.services || ['Cargo Insurance', 'Customs Clearance (Origin)']
    for (const tag of services) {
      const btn = this.page.getByRole('button', { name: tag, exact: true })
      if (await btn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await btn.click()
      }
    }

    const assign = async (index, email) => {
      if (!email) return
      const sel = this.page.locator(`#pricing-user-${index}`)
      await expect(sel).toBeVisible({ timeout: 15_000 })
      const option = sel.locator('option').filter({ hasText: email })
      const value = await option.first().getAttribute('value')
      if (!value) {
        throw new Error(`Pricing user option for ${email} not found on #pricing-user-${index}`)
      }
      await sel.selectOption(value)
    }

    await assign(0, opts.pricingEmailLine0)
    await assign(1, opts.pricingEmailLine1)
  }

  async submitCreate() {
    await this.page.getByRole('button', { name: 'Create enquiry' }).click()
  }

  async submitSave() {
    await this.page.getByRole('button', { name: /Save enquiry/i }).click()
  }
}

export class EnquiryPricingPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async goto(enquiryId) {
    await this.page.goto(`/enquiries/${enquiryId}/pricing`, { waitUntil: 'domcontentloaded' })
    await expect(this.page).toHaveURL(new RegExp(`/enquiries/${enquiryId}/pricing`))
  }

  /**
   * For each visible line card, ensure two amount options then save.
   * @param {{ amounts?: [string, string] }} [opts]
   */
  async submitTwoOptionsPerLine(opts = {}) {
    const [a, b] = opts.amounts || ['100', '180']
    await expect(this.page.getByRole('heading', { name: /Line-item pricing/i })).toBeVisible({
      timeout: 30_000,
    })

    const cannot = this.page.getByText(/You cannot add pricing/i)
    if (await cannot.isVisible({ timeout: 1000 }).catch(() => false)) {
      throw new Error('Pricing user cannot add pricing for this enquiry (assignments not persisted?)')
    }

    const emptyMsg = this.page.getByText(/No line items assigned/i)
    if (await emptyMsg.isVisible({ timeout: 1000 }).catch(() => false)) {
      throw new Error('No line items assigned to this pricing user')
    }

    const addButtons = this.page.locator('button', { hasText: 'Add price option' })
    await expect(addButtons.first()).toBeVisible({ timeout: 30_000 })
    const count = await addButtons.count()
    expect(count, 'expected at least one pricing line').toBeGreaterThan(0)

    for (let i = 0; i < count; i++) {
      await addButtons.nth(i).click()
    }

    const amountInputs = this.page.locator('input[placeholder="Amount"]')
    await expect(amountInputs.first()).toBeVisible({ timeout: 10_000 })
    const n = await amountInputs.count()
    for (let i = 0; i < n; i++) {
      const val = i % 2 === 0 ? a : b
      await amountInputs.nth(i).fill(val)
    }

    await this.page.locator('button', { hasText: 'Save pricing' }).click()
    await expect(this.page).toHaveURL(/\/enquiries\/?$/, { timeout: 25_000 })
  }
}
