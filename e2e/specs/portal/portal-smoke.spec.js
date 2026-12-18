// @ts-check
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { PortalShell } from '../../pages/portal/PortalShell.js'
import { LoginPage } from '../../pages/auth/LoginPage.js'

test.describe('client portal @api @staging @portal', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!roles.portal.email || !roles.portal.password, 'Set E2E_PORTAL_EMAIL and E2E_PORTAL_PASSWORD')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('portal login reaches portal shell @api @staging @smoke', async ({ page }) => {
    await loginAs(page, {
      email: roles.portal.email,
      password: roles.portal.password,
      expectPath: /\/portal/,
    })
    const portal = new PortalShell(page)
    await portal.expectPortal()
    await expect(page.getByText('Checking session…')).toHaveCount(0)
  })

  test('portal enquiries list @api @staging', async ({ page }) => {
    await loginAs(page, {
      email: roles.portal.email,
      password: roles.portal.password,
      expectPath: /\/portal/,
    })
    const portal = new PortalShell(page)
    await portal.goEnquiries()
  })

  test('forced change-password page if gated @api', async ({ page }) => {
    const login = new LoginPage(page)
    await login.goto()
    await login.signIn(roles.portal.email, roles.portal.password)
    // Either portal home or change-password gate
    await expect(page).toHaveURL(/\/portal/, { timeout: 25_000 })
    if (page.url().includes('change-password')) {
      await expect(page.getByRole('heading', { name: /password/i })).toBeVisible()
    }
  })
})
