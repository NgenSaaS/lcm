// @ts-check
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { NavSidebar } from '../../pages/shell/NavSidebar.js'
import { EnquiriesListPage } from '../../pages/crm/EnquiriesPages.js'

test.describe('pricing role CRUD gates @focus @staging', () => {
  test.beforeEach(async ({ page }) => {
    const mode = String(process.env.E2E_MODE || '').toLowerCase()
    test.skip(mode !== 'api' && mode !== 'staging' && mode !== 'focus', 'Requires E2E_MODE=api|staging')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('pricing cannot create clients @focus @staging', async ({ page }) => {
    await loginAs(page, { role: 'pricing', expectPath: /\/(dashboard|enquiries)/ })
    const nav = new NavSidebar(page)
    await expect(nav.link('Clients')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Create client' })).toHaveCount(0)
  })

  test('pricing sees enquiries list @focus @staging', async ({ page }) => {
    await loginAs(page, { role: 'pricing', expectPath: /\/(dashboard|enquiries)/ })
    const list = new EnquiriesListPage(page)
    await list.open()
    await expect(page.getByRole('heading', { name: 'Enquiries', exact: true }).first()).toBeVisible()
    await expect(page.getByRole('link', { name: 'Create enquiry' })).toHaveCount(0)
  })

  test('pricing2 can login @focus @staging', async ({ page }) => {
    test.skip(!roles.pricing2?.email, 'pricing2 credentials missing')
    await loginAs(page, {
      email: roles.pricing2.email,
      password: roles.pricing2.password,
      expectPath: /\/(dashboard|enquiries)/,
    })
  })
})
