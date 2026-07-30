// @ts-check
/**
 * Stakeholder narrative demo — one video per chapter (@demo).
 * Tuned for readable 1080p captures (slow dwells, reduced motion).
 *
 * Remote (prod-local):
 *   E2E_TENANT_BASE_URL=https://alpha.exphosted.com:8443
 *   E2E_PLATFORM_BASE_URL=https://default.exphosted.com:8443
 *   E2E_PORTAL_EMAIL / E2E_PORTAL_PASSWORD from ensure_demo_portal_user.py
 *   npm run test:e2e:demo
 */
import { expect, test } from '@playwright/test'
import {
  prepareDemoShell,
  demoPause,
  demoScrollIntoView,
  loginAsDemo,
  logoutDemo,
  openFirstListRow,
  dwellOnHeading,
  dwellOnTable,
  waitForDemoReady,
} from '../../helpers/index.js'
import { roles, tenantBaseUrl, platformBaseUrl } from '../../fixtures/roles.js'
import { NavSidebar } from '../../pages/shell/NavSidebar.js'
import { PlatformPage } from '../../pages/platform/PlatformPage.js'
import { PortalShell } from '../../pages/portal/PortalShell.js'

test.describe.configure({ mode: 'serial' })

test.describe('stakeholder tour @demo @api', () => {
  test.beforeEach(async ({ page }) => {
    await prepareDemoShell(page)
  })

  test('01 opening landing @demo', async ({ page }) => {
    const origin = tenantBaseUrl() || ''
    await page.goto(origin ? `${origin}/` : '/', { waitUntil: 'domcontentloaded' })
    await waitForDemoReady(page, 3500)
    const brand = page
      .getByRole('heading', { name: /Logistics CRM|Freight|Dashboard|Alpha/i })
      .first()
    if (await brand.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await demoScrollIntoView(page, brand)
      await demoPause(page, 3500)
    }
    const signIn = page.getByRole('link', { name: /Sign in/i }).first()
    if (await signIn.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await demoScrollIntoView(page, signIn)
      await demoPause(page, 2000)
      await signIn.click()
    } else {
      await page.goto(origin ? `${origin}/login` : '/login', {
        waitUntil: 'domcontentloaded',
      })
    }
    await expect(page).toHaveURL(/\/login/, { timeout: 15_000 })
    await waitForDemoReady(page, 3000)
  })

  test('02 admin overview @demo', async ({ page }) => {
    await loginAsDemo(page, 'admin')
    const nav = new NavSidebar(page)
    // Alpha admin may land on Dashboard; platform admins on /platform — either is fine on camera.
    if (/\/platform/.test(page.url())) {
      await page.goto(`${tenantBaseUrl()}/dashboard`, { waitUntil: 'domcontentloaded' }).catch(() => {})
      await waitForDemoReady(page, 2000)
    }
    await dwellOnHeading(page, /Dashboard|Overview|Freight|Welcome/i)
    await demoPause(page, 3000)

    await nav.go('Clients')
    await dwellOnHeading(page, /Client/i)
    await dwellOnTable(page)
    await openFirstListRow(page)

    await nav.go('Enquiries')
    await dwellOnHeading(page, /Enquir/i)
    await dwellOnTable(page)
    await openFirstListRow(page)

    await nav.go('Quotations')
    await dwellOnHeading(page, /Quotation/i)
    await dwellOnTable(page)

    await nav.go('Invoices')
    await dwellOnHeading(page, /Invoice/i)
    await dwellOnTable(page)

    await nav.go('Users')
    await dwellOnHeading(page, /User/i)
    await dwellOnTable(page)
    await logoutDemo(page)
  })

  test('03 sales pipeline @demo', async ({ page }) => {
    await loginAsDemo(page, 'sales')
    const nav = new NavSidebar(page)
    await nav.expectVisible(['Dashboard', 'Clients', 'Enquiries', 'Quotations', 'Invoices'])
    await expect(nav.link('Settings')).toHaveCount(0)
    await expect(nav.link('Users')).toHaveCount(0)
    await demoPause(page, 3000)

    await nav.go('Clients')
    await dwellOnHeading(page, /Client/i)
    await dwellOnTable(page)
    await openFirstListRow(page)

    await nav.go('Enquiries')
    await dwellOnHeading(page, /Enquir/i)
    await dwellOnTable(page)
    await openFirstListRow(page)
    await logoutDemo(page)
  })

  test('04 pricing desk @demo', async ({ page }) => {
    await loginAsDemo(page, 'pricing')
    const nav = new NavSidebar(page)
    await nav.expectVisible(['Enquiries'])
    await expect(nav.link('Clients')).toHaveCount(0)
    await demoPause(page, 2500)

    await nav.go('Enquiries')
    await dwellOnHeading(page, /Enquir/i)
    await dwellOnTable(page)
    const opened = await openFirstListRow(page)
    if (opened) {
      const pricingLink = page.getByRole('link', { name: /Pricing|Open pricing/i }).first()
      if (await pricingLink.isVisible({ timeout: 3_000 }).catch(() => false)) {
        await demoScrollIntoView(page, pricingLink)
        await demoPause(page, 2000)
        await pricingLink.click()
        await waitForDemoReady(page, 4000)
      } else if (/\/enquiries\/[^/]+/.test(page.url())) {
        const id = page.url().match(/\/enquiries\/([^/?#]+)/)?.[1]
        if (id) {
          const origin = tenantBaseUrl()
          const path = `/enquiries/${id}/pricing`
          await page.goto(origin ? `${origin}${path}` : path, {
            waitUntil: 'domcontentloaded',
          })
          await waitForDemoReady(page, 4000)
        }
      }
    }
    await logoutDemo(page)
  })

  test('05 boss reports @demo', async ({ page }) => {
    await loginAsDemo(page, 'boss')
    const nav = new NavSidebar(page)
    await nav.expectVisible(['Reports', 'Settings', 'Users'])
    await demoPause(page, 2500)

    await nav.go('Reports')
    await dwellOnHeading(page, /Report/i)
    await demoPause(page, 3500)
    const tabs = page
      .getByRole('tab')
      .or(page.getByRole('button', { name: /Clients|Invoices|Enquiries/i }))
    const tabCount = await tabs.count().catch(() => 0)
    for (let i = 0; i < Math.min(tabCount, 3); i += 1) {
      await tabs.nth(i).click().catch(() => {})
      await waitForDemoReady(page, 2800)
    }

    if (await nav.link('Shipments').isVisible({ timeout: 2_000 }).catch(() => false)) {
      await nav.go('Shipments')
      await dwellOnHeading(page, /Shipment/i)
      await dwellOnTable(page)
    }

    await nav.go('Settings')
    await dwellOnHeading(page, /Setting/i)
    await demoPause(page, 3000)

    if (await nav.link('Audit logs').isVisible({ timeout: 2_000 }).catch(() => false)) {
      await nav.go('Audit logs')
      await dwellOnHeading(page, /Audit/i)
      await dwellOnTable(page)
    }
    await logoutDemo(page)
  })

  test('06 client portal @demo', async ({ page }) => {
    test.skip(
      !roles.portal.email || !roles.portal.password,
      'Set E2E_PORTAL_EMAIL and E2E_PORTAL_PASSWORD (see ensure_demo_portal_user.py)',
    )
    await loginAsDemo(page, 'portal')
    const portal = new PortalShell(page)
    await portal.expectPortal()
    await waitForDemoReady(page, 3500)

    await portal.goEnquiries()
    await dwellOnHeading(page, /Your enquiries|Enquir/i)
    const hasEnquiries = await dwellOnTable(page)
    expect(
      hasEnquiries,
      'Portal enquiries list is empty — seed portal user against a client with enquiries',
    ).toBeTruthy()

    const quotesNav = page.getByRole('link', { name: /^Quotations?$/i }).first()
    if (await quotesNav.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await quotesNav.click()
      await dwellOnHeading(page, /Quotation/i)
      await dwellOnTable(page)
    }

    const invoicesNav = page.getByRole('link', { name: /^Invoices?$/i }).first()
    if (await invoicesNav.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await invoicesNav.click()
      await dwellOnHeading(page, /Invoice/i)
      await dwellOnTable(page)
    }

    await demoPause(page, 3000)
    await logoutDemo(page)
  })

  test('07 platform management @demo', async ({ page }) => {
    await prepareDemoShell(page, { host: 'platform' })
    await loginAsDemo(page, 'platform', { baseURL: platformBaseUrl() || undefined })
    const platform = new PlatformPage(page)
    const origin = platformBaseUrl()
    if (origin) {
      await page.goto(`${origin}/platform`, { waitUntil: 'domcontentloaded' })
      await expect(page.getByRole('heading', { name: /Tenants/i })).toBeVisible({
        timeout: 20_000,
      })
    } else {
      await platform.goto()
    }
    await dwellOnHeading(page, /Tenants/i)
    await dwellOnTable(page)

    const row = page.locator('table tbody tr').first()
    if (await row.isVisible({ timeout: 10_000 }).catch(() => false)) {
      await demoScrollIntoView(page, row)
      await demoPause(page, 2000)
      const editBtn = row.getByRole('button', { name: /Edit/i }).first()
      if (await editBtn.isVisible({ timeout: 2_000 }).catch(() => false)) {
        await editBtn.click()
      } else {
        await row.getByTitle('Edit').click().catch(() => row.click())
      }
      await demoPause(page, 4000)
      const dialog = page.getByRole('dialog')
      if (await dialog.isVisible({ timeout: 5_000 }).catch(() => false)) {
        const modules = dialog.getByText(/Modules/i).first()
        if (await modules.isVisible({ timeout: 2_000 }).catch(() => false)) {
          await demoScrollIntoView(page, modules)
          await demoPause(page, 3500)
        }
        await demoPause(page, 2500)
        const cancel = dialog.getByRole('button', { name: /Cancel|Close/i }).first()
        if (await cancel.isVisible({ timeout: 2_000 }).catch(() => false)) {
          await cancel.click()
        } else {
          await page.keyboard.press('Escape')
        }
      }
    }

    await expect(page.getByRole('button', { name: 'New tenant' })).toBeVisible()
    await demoScrollIntoView(page, page.getByRole('button', { name: 'New tenant' }))
    await demoPause(page, 3000)
    await logoutDemo(page)
  })
})
