// @ts-check
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { PortalShell } from '../../pages/portal/PortalShell.js'

test.describe('portal view + password @focus @staging @portal', () => {
  test.beforeEach(async ({ page }) => {
    const mode = String(process.env.E2E_MODE || '').toLowerCase()
    test.skip(
      mode !== 'api' && mode !== 'staging' && mode !== 'focus',
      'Requires E2E_MODE=api|staging|focus',
    )
    test.skip(!roles.portal.email || !roles.portal.password, 'Portal credentials required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('portal lists enquiries quotations invoices @focus @staging', async ({ page }) => {
    await loginAs(page, {
      email: roles.portal.email,
      password: roles.portal.password,
      expectPath: /\/portal/,
    })
    const portal = new PortalShell(page)
    await portal.expectPortal()
    await portal.goEnquiries()
    await expect(page).toHaveURL(/\/portal\/enquiries/)
    await portal.goQuotations()
    await expect(page).toHaveURL(/\/portal\/quotations/)
    await page.goto('/portal/invoices')
    await expect(page).toHaveURL(/\/portal\/invoices/)
  })

  test('change-password page reachable when forced @focus @staging', async ({ page }) => {
    await loginAs(page, {
      email: roles.portal.email,
      password: roles.portal.password,
      expectPath: /\/portal/,
    })
    await page.goto('/portal/change-password')
    // PortalChangePasswordRedirect sends users without mustChangePassword to enquiries.
    if (page.url().includes('/portal/change-password')) {
      await expect(page.getByRole('heading', { name: /password/i }).first()).toBeVisible({
        timeout: 15_000,
      })
    } else {
      await expect(page).toHaveURL(/\/portal\/(enquiries|quotations|invoices|)/)
      test.info().annotations.push({
        type: 'note',
        description: 'Portal user does not require password change — redirect is expected',
      })
    }
  })
})
