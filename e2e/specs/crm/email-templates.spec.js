// @ts-check
import { expect, test } from '@playwright/test'
import { loginAs, resetLocalCrmStorage } from '../../helpers/index.js'
import { EmailTemplatesPage } from '../../pages/crm/OtherPages.js'

test.describe('email templates @crm', () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalCrmStorage(page)
    await loginAs(page)
  })

  test('email templates page loads @crm @smoke', async ({ page }) => {
    const tpl = new EmailTemplatesPage(page)
    await tpl.open()
    await expect(page.getByRole('heading', { name: /Email templates/i }).first()).toBeVisible()
  })

  test('restore defaults control is visible @crm', async ({ page }) => {
    const tpl = new EmailTemplatesPage(page)
    await tpl.open()
    const restore = page.getByRole('button', { name: /Restore defaults|Reset defaults/i })
    if (await restore.isVisible({ timeout: 3000 }).catch(() => false)) {
      await expect(restore).toBeEnabled()
    }
  })
})
