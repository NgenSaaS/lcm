// @ts-check
/**
 * Shared CRM helpers for multi-step commercial journeys.
 */
import { expect } from '@playwright/test'
import { ClientsListPage, ClientFormPage } from '../pages/crm/ClientsPages.js'
import { EnquiriesListPage, EnquiryFormPage, EnquiryPricingPage } from '../pages/crm/EnquiriesPages.js'
import { QuotationsListPage, QuotationFormPage } from '../pages/crm/QuotationsPages.js'
import { InvoicesListPage, InvoiceFormPage } from '../pages/crm/InvoicesPages.js'
import { QuoteRespondPage } from '../pages/public/QuoteRespondPage.js'
import { assertPdfDownload } from './pdf.js'

/**
 * @param {import('@playwright/test').Page} page
 * @param {string} company
 */
export async function createClientNamed(page, company) {
  const list = new ClientsListPage(page)
  const form = new ClientFormPage(page)
  await list.open()
  await list.openCreate()
  await form.fillMinimal({
    clientName: 'E2E Contact',
    companyName: company,
    email: `e2e-${Date.now()}@example.com`,
    phone: '+1-555-0100',
  })
  await form.submitCreate()
  await expect(page).toHaveURL(/\/clients/)
  await expect(page.getByRole('link', { name: 'Create client' })).toBeVisible({ timeout: 15_000 })
  const search = page.getByPlaceholder(/Search all columns/i)
  if (await search.isVisible({ timeout: 3000 }).catch(() => false)) {
    await search.fill(company)
  }
  await expect(page.getByText(company).first()).toBeVisible({ timeout: 20_000 })
  return company
}

/**
 * Full client create; returns ids + portalInitialPassword from API when present.
 * @param {import('@playwright/test').Page} page
 * @param {Parameters<ClientFormPage['fillFull']>[0]} data
 */
export async function createClientFull(page, data) {
  const list = new ClientsListPage(page)
  const form = new ClientFormPage(page)
  await list.open()
  await list.openCreate()
  await form.fillFull(data)

  const respPromise = page.waitForResponse(
    (r) =>
      r.url().includes('/api/clients') &&
      r.request().method() === 'POST' &&
      (r.status() === 201 || r.status() === 200),
    { timeout: 45_000 },
  )
  await form.submitCreate()
  const resp = await respPromise
  const json = await resp.json().catch(() => ({}))
  await expect(page).toHaveURL(/\/clients/, { timeout: 20_000 })

  const search = page.getByPlaceholder(/Search all columns/i)
  if (await search.isVisible({ timeout: 3000 }).catch(() => false)) {
    await search.fill(data.companyName)
  }
  const label = data.companyName
  await expect(
    page.getByText(label).or(page.getByText(data.clientName)).first(),
  ).toBeVisible({ timeout: 20_000 })

  if (!json.id) {
    throw new Error('Client create response missing id')
  }
  if (String(json.clientName || '') === 'New client' && !json.companyName) {
    throw new Error(
      'Client create ignored SPA fields (got New client) — backend must accept flat ClientWrite',
    )
  }

  return {
    id: json.id || '',
    companyName: json.companyName || data.companyName,
    email: json.email || data.email,
    portalInitialPassword: json.portalInitialPassword || '',
    logoUrl: data.logoUrl || '',
  }
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {{
 *   companyLabel: string
 *   line1Desc: string
 *   line2Desc: string
 *   pricingEmail: string
 *   pricing2Email: string
 * }} opts
 */
export async function fillEnquiryMultiLineWithAssignments(page, opts) {
  const list = new EnquiriesListPage(page)
  const form = new EnquiryFormPage(page)
  await list.open()
  await list.openCreate()
  await form.selectClientByLabel(opts.companyLabel)

  const pricingUser = page.locator('#pricing-user-0')
  if (!(await pricingUser.isVisible({ timeout: 5000 }).catch(() => false))) {
    // Cargo section may need scroll; still try fill.
  }

  await form.fillMultiLineWithAssignments({
    line1Desc: opts.line1Desc,
    line2Desc: opts.line2Desc,
    services: ['Cargo Insurance', 'Customs Clearance (Origin)'],
    pricingEmailLine0: opts.pricingEmail,
    pricingEmailLine1: opts.pricing2Email,
  })

  const respPromise = page.waitForResponse(
    (r) =>
      r.url().includes('/api/enquiries') &&
      r.request().method() === 'POST' &&
      (r.status() === 201 || r.status() === 200),
    { timeout: 45_000 },
  )
  await form.submitCreate()
  const resp = await respPromise
  const json = await resp.json().catch(() => ({}))
  await expect(page).toHaveURL(/\/enquiries/, { timeout: 20_000 })
  return {
    id: json.id || '',
    enquiryId: json.enquiryId || json.id || '',
  }
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {string} enquiryId
 * @param {{ amounts?: [string, string] }} [opts]
 */
export async function submitPricingOptions(page, enquiryId, opts = {}) {
  const pricing = new EnquiryPricingPage(page)
  await pricing.goto(enquiryId)
  await pricing.submitTwoOptionsPerLine(opts)
}

/**
 * Create quotation from enquiry keeping L1 (lowest) selections; status Sent.
 * @param {import('@playwright/test').Page} page
 * @param {{ companyLabel: string, enquiryLabel: string, expectedClientId?: string, clientEmail?: string }} opts
 */
export async function createQuotationFromEnquiryL1(page, opts) {
  const list = new QuotationsListPage(page)
  const form = new QuotationFormPage(page)
  await list.open()
  await list.openCreate()
  await form.selectClientByLabel(opts.companyLabel, { email: opts.clientEmail })
  await form.selectEnquiryByLabel(opts.enquiryLabel)
  await form.confirmL1PriceSelection()
  await form.setStatus('Sent')

  const respPromise = page.waitForResponse(
    (r) =>
      r.url().includes('/api/quotations') &&
      r.request().method() === 'POST' &&
      (r.status() === 201 || r.status() === 200),
    { timeout: 45_000 },
  )
  await form.submitCreate()
  const resp = await respPromise
  const json = await resp.json().catch(() => ({}))
  await expect(page).toHaveURL(/\/quotations/, { timeout: 20_000 })

  if (opts.expectedClientId && json.clientId && json.clientId !== opts.expectedClientId) {
    throw new Error(
      `Quotation clientId mismatch: got ${json.clientId}, expected ${opts.expectedClientId}`,
    )
  }

  let token = json.clientResponseToken || ''
  if (!token && json.id) {
    token = await page.evaluate(async (id) => {
      const r = await fetch(`/api/quotations/${encodeURIComponent(id)}`, {
        credentials: 'include',
      })
      if (!r.ok) return ''
      const body = await r.json()
      return body.clientResponseToken || ''
    }, json.id)
  }

  return {
    id: json.id || '',
    quoteId: json.quoteId || json.id || '',
    clientId: json.clientId || '',
    clientResponseToken: token,
  }
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {{ id: string, token: string }} opts
 */
export async function acceptQuotationPublic(page, opts) {
  const respond = new QuoteRespondPage(page)
  await respond.acceptQuotationPublic(opts)
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {{ companyLabel: string, quoteLabel: string, clientEmail?: string }} opts
 */
export async function createInvoiceFromAcceptedQuote(page, opts) {
  const list = new InvoicesListPage(page)
  const form = new InvoiceFormPage(page)
  await list.open()
  await list.openCreate()
  await form.selectClientByLabel(opts.companyLabel, { email: opts.clientEmail })
  await form.selectQuoteByLabel(opts.quoteLabel)
  // Lines should populate from L1 selections
  await expect(page.locator('#in-0')).not.toHaveValue('', { timeout: 15_000 })
  await form.fillBillingAddress('12 MG Road, Bengaluru 560001').catch(() => {})
  await form.submitCreate()
  const m = page.url().match(/\/invoices\/([^/]+)\/edit/)
  return { id: m?.[1] || '', form }
}

export { assertPdfDownload }
