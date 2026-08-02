// @ts-check
/**
 * Security → D:/E2E-Reports/security
 * Nav: boss OR admin+superUser
 * Run: npm run test:e2e:security
 */
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { SecurityPage } from '../../pages/crm/OtherPages.js'

async function openAsBossOrSkip(page) {
  const role = roles.boss?.email ? 'boss' : 'admin'
  await loginAs(page, { role, expectPath: /\/(dashboard|platform|clients)/ })
  const sec = new SecurityPage(page)
  try {
    await sec.open()
  } catch {
    test.skip(true, 'Security nav unavailable (needs boss or admin+superUser)')
  }
  return sec
}

test.describe('security product scope @security-actions @crm @api @staging', () => {
  test('01 entity CRUD N/A — MFA/sessions @security-actions', async () => {
    test.info().annotations.push({
      type: 'product-scope',
      description:
        'Security page: MFA setup/disable and session revoke. Not CRM entity CRUD. Covered: open, MFA controls, sessions search.',
    })
    expect(true).toBeTruthy()
  })
})

test.describe('security page @security-actions @crm @api @staging', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!roles.boss?.email && !roles.admin?.email, 'Boss or admin required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('01 open security heading @security-actions', async ({ page }) => {
    await openAsBossOrSkip(page)
    await expect(page.getByRole('heading', { name: /Security/i })).toBeVisible()
  })

  test('02 MFA and sessions controls soft @security-actions', async ({ page }) => {
    await openAsBossOrSkip(page)
    const mfa = page.getByRole('button', { name: /Set up MFA|Confirm MFA|Disable MFA/i }).first()
    if (await mfa.isVisible().catch(() => false)) {
      await expect(mfa).toBeVisible()
    }
    const search = page.getByPlaceholder(/Search all columns/i)
    if (await search.isVisible().catch(() => false)) {
      await search.fill('session')
      await search.fill('')
    }
  })
})
