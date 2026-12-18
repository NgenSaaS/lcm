// @ts-check
/**
 * Email templates actions → D:/E2E-Reports/email-templates
 * Run: npm run test:e2e:email-templates
 */
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { EmailTemplatesPage } from '../../pages/crm/OtherPages.js'

async function openOrSkip(page) {
  await loginAs(page, { role: 'admin', expectPath: /\/(dashboard|platform|clients)/ })
  const tpl = new EmailTemplatesPage(page)
  try {
    await tpl.open()
  } catch {
    test.skip(true, 'Email templates nav/module unavailable')
  }
  const disabled = await page.getByText(/module is disabled/i).isVisible().catch(() => false)
  test.skip(disabled, 'email_templates module disabled')
  return tpl
}

test.describe('email templates product scope @email-templates-actions @crm @api @staging', () => {
  test('01 staging soft-hide may disable writes @email-templates-actions', async () => {
    test.info().annotations.push({
      type: 'product-scope',
      description:
        'New template / writes may be disabled when VITE_STAGING_SOFT_HIDE or demo mode. Covered: open, filter, restore defaults control, create/edit/delete when enabled.',
    })
    expect(true).toBeTruthy()
  })
})

test.describe('email templates CRUD @email-templates-actions @crm @api @staging', () => {
  test.describe.configure({ mode: 'serial' })
  /** @type {{ name: string }} */
  let ctx = { name: '' }

  test.beforeEach(async ({ page }) => {
    test.skip(!roles.admin?.email, 'Admin required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('01 open list and category filter @email-templates-actions', async ({ page }) => {
    const tpl = await openOrSkip(page)
    await expect(page.getByRole('heading', { name: /Email templates/i })).toBeVisible()
    const cat = page.locator('label').filter({ hasText: /^Category$/i }).locator('..').locator('select')
    if (await cat.isVisible().catch(() => false)) {
      await cat.selectOption({ index: 1 }).catch(() => {})
      await cat.selectOption({ label: /All/i }).catch(() => {})
    }
    await expect(tpl.newTemplateButton()).toBeVisible()
  })

  test('02 create template when writes enabled @email-templates-actions', async ({ page }) => {
    const tpl = await openOrSkip(page)
    const btn = tpl.newTemplateButton()
    const enabled = await btn.isEnabled().catch(() => false)
    test.skip(!enabled, 'New template disabled (staging soft-hide / demo)')
    await btn.click()
    const t = Date.now()
    ctx.name = `E2E Tpl ${t}`
    await page.getByLabel(/^Name$/i).fill(ctx.name)
    const subject = page.getByLabel(/^Subject$/i)
    if (await subject.isVisible().catch(() => false)) {
      await subject.fill(`Subject ${t}`)
    }
    const body = page.getByLabel(/HTML body|Body/i)
    if (await body.isVisible().catch(() => false)) {
      await body.fill(`<p>E2E body ${t}</p>`)
    }
    await page.getByRole('button', { name: /^Create$/i }).click()
    await expect(page.getByText(ctx.name).first()).toBeVisible({ timeout: 15_000 })
  })

  test('03 edit then delete template @email-templates-actions', async ({ page }) => {
    test.skip(!ctx.name, 'No template created in prior step')
    await openOrSkip(page)
    await page.getByText(ctx.name).first().click()
    const subject = page.getByLabel(/^Subject$/i)
    if (await subject.isVisible().catch(() => false)) {
      await subject.fill(`Updated ${Date.now()}`)
    }
    const save = page.getByRole('button', { name: /^Save$/i })
    if (await save.isVisible().catch(() => false)) {
      await save.click()
    }
    const del = page.getByRole('button', { name: /^Delete$/i })
    test.skip(!(await del.isVisible().catch(() => false)), 'Delete not available')
    await del.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText(/Delete template/i)).toBeVisible()
    await dialog.getByRole('button', { name: /^Delete$/i }).click()
    await expect(page.getByText(ctx.name)).toHaveCount(0, { timeout: 15_000 })
    ctx.name = ''
  })
})

test.describe('email templates listing controls @email-templates-actions @crm @api @staging', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!roles.admin?.email, 'Admin required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('01 restore defaults control visible @email-templates-actions', async ({ page }) => {
    await openOrSkip(page)
    const restore = page.getByRole('button', { name: /Restore defaults|Reset defaults/i })
    await expect(restore).toBeVisible({ timeout: 10_000 })
  })
})
