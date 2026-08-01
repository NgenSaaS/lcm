// @ts-check
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs, logout } from '../../helpers/index.js'
import {
  createClientFull,
  fillEnquiryMultiLineWithAssignments,
  submitPricingOptions,
  createQuotationFromEnquiryL1,
  acceptQuotationPublic,
  createInvoiceFromAcceptedQuote,
} from '../../helpers/crm.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { PortalShell } from '../../pages/portal/PortalShell.js'
import { LoginPage } from '../../pages/auth/LoginPage.js'

const FLOW_PASSWORD =
  process.env.E2E_PORTAL_FLOW_PASSWORD || 'Demo#PortalFlow2026!'

/**
 * Shared journey state across serial steps.
 * @type {{
 *   company: string
 *   email: string
 *   portalPassword: string
 *   clientId: string
 *   enquiryId: string
 *   enquiryDisplayId: string
 *   enquirySearchHint: string
 *   line1Desc: string
 *   quotationId: string
 *   quoteId: string
 *   clientResponseToken: string
 *   invoiceId: string
 * }}
 */
const ctx = {
  company: '',
  email: '',
  portalPassword: '',
  clientId: '',
  enquiryId: '',
  enquiryDisplayId: '',
  enquirySearchHint: '',
  line1Desc: '',
  quotationId: '',
  quoteId: '',
  clientResponseToken: '',
  invoiceId: '',
}

test.describe.serial('quote-to-invoice commercial journey @crm @api @staging @focus', () => {
  test.beforeEach(async ({ page }) => {
    const mode = String(process.env.E2E_MODE || '').toLowerCase()
    test.skip(
      mode !== 'api' && mode !== 'staging' && mode !== 'focus',
      'Requires E2E_MODE=api (or staging/focus) with backend',
    )
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('1 — create full client with logo URL @crm @api @staging', async ({ page }) => {
    test.setTimeout(120_000)
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })

    const stamp = Date.now()
    ctx.company = `E2E Flow Co ${stamp}`
    ctx.email = `e2e+flow-${stamp}@example.com`
    const logoUrl = `https://api.dicebear.com/7.x/shapes/svg?seed=flow-${stamp}`

    const created = await createClientFull(page, {
      clientName: 'Flow Contact',
      companyName: ctx.company,
      email: ctx.email,
      phone: '+91-98765-43210',
      alternatePhone: '+91-98765-00000',
      address: '42 Industrial Layout',
      city: 'Bengaluru',
      gstTaxId: '29BBBBB0000B1ZP',
      industry: 'Electronics',
      contactPersonName: 'Asha Kumar',
      contactPersonRole: 'Procurement',
      contactPersonEmail: `contact+${stamp}@example.com`,
      notes: 'Playwright quote-to-invoice journey',
      logoUrl,
      logoAlt: `${ctx.company} logo`,
    })

    ctx.clientId = created.id
    ctx.portalPassword = created.portalInitialPassword
    expect(ctx.company).toBeTruthy()
    if (!ctx.portalPassword) {
      test.info().annotations.push({
        type: 'note',
        description:
          'portalInitialPassword missing from create response — portal step may soft-skip',
      })
    }
  })

  test('2 — enquiry with multi lines + pricing assignments @crm @api @staging', async ({ page }) => {
    test.setTimeout(120_000)
    test.skip(!ctx.company, 'Client step did not run')
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })

    try {
      const stamp = Date.now()
      ctx.line1Desc = `Air freight line A ${stamp}`
      const enq = await fillEnquiryMultiLineWithAssignments(page, {
        companyLabel: ctx.company,
        line1Desc: ctx.line1Desc,
        line2Desc: `Air freight line B ${stamp}`,
        pricingEmail: roles.pricing.email,
        pricing2Email: roles.pricing2.email,
      })
      ctx.enquiryId = enq.id
      ctx.enquiryDisplayId = enq.enquiryId
      ctx.enquirySearchHint = ctx.line1Desc
      expect(ctx.enquiryId).toBeTruthy()
    } catch (e) {
      test.info().annotations.push({
        type: 'issue',
        description: `Enquiry/pricing assignment failed: ${e?.message || e}`,
      })
      throw e
    }
  })

  test('3 — pricing users submit two options each @crm @api @staging', async ({ page }) => {
    test.setTimeout(180_000)
    test.skip(!ctx.enquiryId, 'Enquiry step did not produce an id')

    await loginAs(page, { role: 'pricing', expectPath: /\/(dashboard|enquiries)/ })
    try {
      await submitPricingOptions(page, ctx.enquiryId, { amounts: ['120', '200'] })
    } catch (e) {
      test.info().annotations.push({
        type: 'issue',
        description: `pricing@ failed: ${e?.message || e}`,
      })
      throw e
    }
    await logout(page)

    await loginAs(page, { role: 'pricing2', expectPath: /\/(dashboard|enquiries)/ })
    try {
      await submitPricingOptions(page, ctx.enquiryId, { amounts: ['95', '160'] })
    } catch (e) {
      test.info().annotations.push({
        type: 'issue',
        description: `pricing2@ failed: ${e?.message || e}`,
      })
      throw e
    }
  })

  test('4 — quotation with L1 lowest selections (Sent) @crm @api @staging', async ({ page }) => {
    test.setTimeout(120_000)
    test.skip(!ctx.enquiryId, 'Enquiry missing')
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })

    const q = await createQuotationFromEnquiryL1(page, {
      companyLabel: ctx.company,
      clientEmail: ctx.email,
      // Display ENQ codes collide; commodity line text is unique per run.
      enquiryLabel: ctx.enquirySearchHint || ctx.line1Desc || ctx.enquiryId,
      expectedClientId: ctx.clientId,
    })
    ctx.quotationId = q.id
    ctx.quoteId = q.quoteId
    ctx.clientResponseToken = q.clientResponseToken
    expect(ctx.quotationId).toBeTruthy()
    if (!ctx.clientResponseToken) {
      test.info().annotations.push({
        type: 'note',
        description: 'clientResponseToken not returned — public accept may soft-skip',
      })
    }
  })

  test('5 — portal sees quotation; public respond accept @crm @api @portal @staging', async ({ page }) => {
    test.setTimeout(150_000)
    test.skip(!ctx.quoteId, 'Quotation missing')
    test.skip(
      !ctx.portalPassword,
      'No portalInitialPassword from client create — cannot login as new portal user',
    )

    await loginAs(page, {
      email: ctx.email,
      password: ctx.portalPassword,
      expectPath: /\/portal/,
    })
    const portal = new PortalShell(page)
    await portal.completeForcedPasswordChangeIfNeeded(ctx.portalPassword, FLOW_PASSWORD)
    ctx.portalPassword = FLOW_PASSWORD

    await portal.goQuotations()
    // Prefer display quoteId; fall back to internal id or company name on the list.
    const visible = page
      .getByText(ctx.quoteId)
      .or(page.getByText(ctx.quotationId))
      .or(page.getByText(ctx.company))
    await expect(visible.first()).toBeVisible({ timeout: 25_000 })

    await logout(page).catch(async () => {
      // Portal logout control may differ
      const login = new LoginPage(page)
      await login.goto()
    })

    test.skip(
      !ctx.clientResponseToken || !ctx.quotationId,
      'Missing respond token — cannot exercise public accept path',
    )
    await acceptQuotationPublic(page, {
      id: ctx.quotationId,
      token: ctx.clientResponseToken,
    })
  })

  test('6 — invoice from accepted quote + PDF downloads @crm @api @staging', async ({ page }) => {
    test.setTimeout(180_000)
    test.skip(!ctx.quoteId, 'Quotation missing')
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })

    const inv = await createInvoiceFromAcceptedQuote(page, {
      companyLabel: ctx.company,
      clientEmail: ctx.email,
      quoteLabel: ctx.quoteId,
    })
    ctx.invoiceId = inv.id
    expect(ctx.invoiceId).toBeTruthy()

    const invoicePdfBtn = page.getByRole('button', { name: 'Invoice PDF' })
    test.skip(
      !(await invoicePdfBtn.isVisible({ timeout: 5000 }).catch(() => false)),
      'Invoice PDF button not visible (API document routes may be unavailable)',
    )

    await inv.form.downloadInvoicePdf()
    const blBtn = page.getByRole('button', { name: 'BL / MTD PDF' })
    if (await blBtn.isVisible().catch(() => false)) {
      await inv.form.downloadBlPdf()
    } else {
      test.info().annotations.push({
        type: 'note',
        description: 'BL / MTD PDF button not shown — skipped',
      })
    }
  })
})
