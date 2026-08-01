// @ts-check
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs, logout } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { NavSidebar } from '../../pages/shell/NavSidebar.js'

function requireStagingOrApi() {
  const mode = String(process.env.E2E_MODE || '').toLowerCase()
  test.skip(mode !== 'api' && mode !== 'staging' && mode !== 'focus', 'Requires E2E_MODE=api|staging')
}

test.describe('auth roles login matrix @focus @staging', () => {
  test.beforeEach(async ({ page }) => {
    requireStagingOrApi()
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  for (const role of /** @type {const} */ (['admin', 'sales', 'pricing', 'boss'])) {
    test(`${role} can login and logout @focus @staging`, async ({ page }) => {
      await loginAs(page, {
        role,
        expectPath: /\/(dashboard|enquiries|clients|reports|platform)/,
      })
      await expect(page.getByText('Checking session…')).toHaveCount(0)
      await logout(page)
    })
  }

  test('pricing denied clients route @focus @staging', async ({ page }) => {
    await loginAs(page, { role: 'pricing', expectPath: /\/(dashboard|enquiries)/ })
    const nav = new NavSidebar(page)
    await expect(nav.link('Clients')).toHaveCount(0)
    await page.goto('/clients')
    await expect(page).not.toHaveURL(/\/clients$/, { timeout: 10_000 })
  })

  test('sales denied settings edit surface @focus @staging', async ({ page }) => {
    await loginAs(page, { role: 'sales', expectPath: /\/(dashboard|enquiries|clients)/ })
    const nav = new NavSidebar(page)
    await expect(nav.link('Settings')).toHaveCount(0)
  })
})
