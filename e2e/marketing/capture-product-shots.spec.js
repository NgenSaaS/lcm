// @ts-check
/**
 * Capture product screenshots with seeded demo rows (never empty tables).
 * Run: npm run marketing:capture
 * Portal: CAPTURE_USE_API=1 + E2E_PORTAL_* (otherwise portal shot is skipped — not cloned).
 */
import fs from 'node:fs'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, resetLocalCrmStorage } from '../helpers/storage.js'
import { loginAs } from '../helpers/auth.js'
import { dismissModals, dismissToasts, waitForDemoReady } from '../helpers/demo.js'
import { EnquiriesListPage, EnquiryFormPage } from '../pages/crm/EnquiriesPages.js'
import { QuotationsListPage, QuotationFormPage } from '../pages/crm/QuotationsPages.js'
import { InvoicesListPage, InvoiceFormPage } from '../pages/crm/InvoicesPages.js'
import { ClientsListPage, ClientFormPage } from '../pages/crm/ClientsPages.js'
import { roles, tenantSlug } from '../fixtures/roles.js'

const OUT_DIR = path.resolve(
  process.env.CAPTURE_RAW_DIR || 'artifacts/marketing-capture',
)

/** Staff lists that must show seeded pipeline rows — never capture empty tables. */
const STAFF_SHOTS = [
  { id: 'enquiries', path: '/enquiries' },
  { id: 'quotations', path: '/quotations' },
  { id: 'invoices', path: '/invoices' },
  { id: 'clients', path: '/clients' },
]

const DEMO_CLIENTS = [
  { company: 'Coastal Imports Pvt Ltd', contact: 'Priya Nair', email: 'priya.nair@coastal-imports.example', phone: '+91 44 4001 2200' },
  { company: 'Skybridge Pharma Logistics', contact: 'Arjun Mehta', email: 'arjun.mehta@skybridge-pharma.example', phone: '+91 11 4155 9080' },
  { company: 'Deccan Autoparts Forwarding', contact: 'Kavya Reddy', email: 'kavya.reddy@deccan-auto.example', phone: '+91 20 2567 4411' },
]

async function hideEphemeralUi(page) {
  await page
    .addStyleTag({
      content: `
      [data-sonner-toaster],
      .fixed.bottom-6.right-6,
      .qeb-fab-anchor,
      .qeb-fab-wrap,
      img[src*="quick-enquiry-bot"],
      [aria-label*="Collapse sidebar" i],
      [aria-label*="Expand sidebar" i],
      button[title*="Collapse" i] {
        display: none !important;
        visibility: hidden !important;
      }
    `,
    })
    .catch(() => {})
}

async function waitForListReady(page) {
  await dismissModals(page)
  await dismissToasts(page)
  await page
    .locator('.animate-pulse, [data-skeleton]')
    .first()
    .waitFor({ state: 'hidden', timeout: 12_000 })
    .catch(() => {})
  await page.waitForTimeout(600)
}

/**
 * Prefer main canvas (no outer browser chrome duplication in marketing frames).
 * @param {import('@playwright/test').Page} page
 * @param {string} id
 * @param {string} routePath
 */
async function captureRoute(page, id, routePath) {
  await page.goto(routePath, { waitUntil: 'domcontentloaded' })
  await waitForDemoReady(page, 800)
  await hideEphemeralUi(page)
  await waitForListReady(page)

  const outPath = path.join(OUT_DIR, `${id}.png`)
  const main = page.locator('main.va-canvas, main').first()
  if (await main.isVisible({ timeout: 3_000 }).catch(() => false)) {
    await main.screenshot({ path: outPath, animations: 'disabled' })
  } else {
    await page.screenshot({ path: outPath, fullPage: false, animations: 'disabled' })
  }
  return outPath
}

/**
 * Seed readable marketing demo rows (clients + enquiries).
 * @param {import('@playwright/test').Page} page
 */
async function seedMarketingDemoData(page) {
  const clientsList = new ClientsListPage(page)
  const clientForm = new ClientFormPage(page)
  for (const c of DEMO_CLIENTS) {
    await clientsList.open()
    await clientsList.openCreate()
    await clientForm.fillMinimal({
      clientName: c.contact,
      companyName: c.company,
      email: c.email,
      phone: c.phone,
    })
    await clientForm.submitCreate()
    await expect(page).toHaveURL(/\/clients/)
    await expect(page.getByText(c.company).first()).toBeVisible({ timeout: 20_000 })
  }

  const list = new EnquiriesListPage(page)
  const form = new EnquiryFormPage(page)

  for (let i = 0; i < DEMO_CLIENTS.length; i += 1) {
    const company = DEMO_CLIENTS[i].company
    await list.open()
    await list.openCreate()
    await form.selectClientByLabel(company)
    await form.setServiceType(i === 0 ? 'sea' : i === 1 ? 'air' : 'road').catch(() => {})
    await form.setShipmentType('Export').catch(() => {})
    await form.fillCargoDescription(
      i === 0
        ? 'FCL 40HC electronics — Chennai to Singapore'
        : i === 1
          ? 'Pharma cold-chain air freight — DEL to FRA'
          : 'Auto parts LTL — Pune to Dubai',
    )
    const budget = page.locator('#targetBudget')
    if (await budget.isVisible({ timeout: 2_000 }).catch(() => false)) {
      await budget.fill(String(18000 - i * 4200))
    }
    const qty = page.locator('#cargo-qty-0')
    if (await qty.isVisible({ timeout: 2_000 }).catch(() => false)) {
      await qty.fill(String(10 + i * 5))
    }
    const kg = page.locator('#cargo-kg-0')
    if (await kg.isVisible({ timeout: 2_000 }).catch(() => false)) {
      await kg.fill(String(200 + i * 50))
    }
    // Soft-assign pricing if options exist (local CRM may not require it).
    const pricing = page.locator('#pricing-user-0')
    if (await pricing.isVisible({ timeout: 2_000 }).catch(() => false)) {
      const opts = pricing.locator('option')
      const count = await opts.count()
      for (let o = 0; o < count; o += 1) {
        const value = await opts.nth(o).getAttribute('value')
        if (value) {
          await pricing.selectOption(value).catch(() => {})
          break
        }
      }
    }
    await form.submitCreate()
    await expect(page).toHaveURL(/\/enquiries/, { timeout: 20_000 }).catch(() => {})
    await waitForDemoReady(page, 500)
  }

  const quotes = new QuotationsListPage(page)
  const quoteForm = new QuotationFormPage(page)
  for (let i = 0; i < DEMO_CLIENTS.length; i += 1) {
    await quotes.open()
    await quotes.openCreate()
    await quoteForm.selectClientByLabel(DEMO_CLIENTS[i].company)
    await quoteForm.fillFirstItem(
      i === 0 ? 'Ocean freight + THC' : i === 1 ? 'Air freight + handling' : 'Road haulage',
      String(18000 - i * 4200),
    )
    await quoteForm.setStatus(i === 0 ? 'Sent' : i === 1 ? 'Draft' : 'Accepted').catch(() => {})
    await quoteForm.submitCreate()
    await expect(page).toHaveURL(/\/quotations/, { timeout: 20_000 }).catch(() => {})
    await waitForDemoReady(page, 400)
  }

  const invoices = new InvoicesListPage(page)
  const invoiceForm = new InvoiceFormPage(page)
  for (let i = 0; i < DEMO_CLIENTS.length; i += 1) {
    await invoices.open()
    await invoices.openCreate()
    await invoiceForm.selectClientByLabel(DEMO_CLIENTS[i].company)
    await invoiceForm.fillBillingAddress(`${DEMO_CLIENTS[i].company}, trade desk`)
    await invoiceForm.fillFirstItem(
      i === 0 ? 'Freight invoice' : i === 1 ? 'Air freight invoice' : 'Road freight invoice',
      String(18000 - i * 4200),
    )
    await invoiceForm.submitCreate()
    await waitForDemoReady(page, 400)
  }
}

test.describe('marketing product captures', () => {
  test.beforeAll(() => {
    fs.mkdirSync(OUT_DIR, { recursive: true })
  })

  test('capture staff routes with seeded demo data @marketing-capture', async ({ page }) => {
    test.setTimeout(360_000)
    await page.setViewportSize({ width: 1440, height: 900 })

    const useApi = String(process.env.CAPTURE_USE_API || '').trim() === '1'
    if (useApi) {
      await prepareBrowserShell(page, { tenant: tenantSlug() })
    } else {
      await resetLocalCrmStorage(page)
    }

    await loginAs(page, {
      email: roles.sales.email,
      password: roles.sales.password,
      expectPath: /\/(dashboard|enquiries|platform|clients)/,
    })
    await hideEphemeralUi(page)
    if (!useApi) {
      await seedMarketingDemoData(page)
    }

    for (const shot of STAFF_SHOTS) {
      const outPath = await captureRoute(page, shot.id, shot.path)
      test.info().attachments.push({ name: shot.id, path: outPath, contentType: 'image/png' })
      const empty = page.getByText(/No rows match your filters/i)
      await expect(empty, `${shot.id} list must not be empty`).toHaveCount(0, { timeout: 8_000 })
    }

    if (roles.portal.email && roles.portal.password) {
      await page.goto('/login', { waitUntil: 'domcontentloaded' })
      await prepareBrowserShell(page, { tenant: tenantSlug() })
      await loginAs(page, {
        email: roles.portal.email,
        password: roles.portal.password,
        expectPath: /\/portal/,
      })
      await hideEphemeralUi(page)
      await captureRoute(page, 'portal', '/portal/quotations')
    } else {
      test.info().annotations.push({
        type: 'note',
        description:
          'Portal capture skipped (no E2E_PORTAL_*). Marketing site omits portal product tab until a real capture exists.',
      })
      // Remove stale portal clone if present
      const stale = path.join(OUT_DIR, 'portal.png')
      if (fs.existsSync(stale)) fs.unlinkSync(stale)
    }
  })
})
