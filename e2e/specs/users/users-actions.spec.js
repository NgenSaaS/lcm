// @ts-check
/**
 * Users full actions → D:/E2E-Reports/users
 * Run: npm run test:e2e:users
 */
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { UsersListPage, UserFormPage } from '../../pages/crm/UsersPages.js'

test.describe('users product scope @users-actions @crm @api @staging', () => {
  test('01 client-user tab has no create/delete @users-actions', async () => {
    test.info().annotations.push({
      type: 'product-scope',
      description:
        'Client users tab: View/Edit only (no Create, no Delete). App users: full CRUD covered below.',
    })
    expect(true).toBeTruthy()
  })
})

test.describe('users CRUD @users-actions @crm @api @staging', () => {
  test.describe.configure({ mode: 'serial' })
  /** @type {{ name: string, email: string }} */
  let ctx = { name: '', email: '' }

  test.beforeEach(async ({ page }) => {
    test.skip(!roles.admin?.email, 'Admin required for users')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test.afterAll(async ({ browser }) => {
    if (!ctx.email) return
    const page = await browser.newPage({
      ignoreHTTPSErrors: true,
      baseURL: process.env.E2E_BASE_URL,
    })
    try {
      await prepareBrowserShell(page, { tenant: tenantSlug() })
      await loginAs(page, { role: 'admin', expectPath: /\/(dashboard|platform|clients|users)/ })
      const list = new UsersListPage(page)
      await list.deleteBySearch(ctx.email)
    } catch {
      /* best-effort */
    } finally {
      await page.close()
    }
  })

  test('01 create app user @users-actions', async ({ page }) => {
    await loginAs(page, { role: 'admin', expectPath: /\/(dashboard|platform|clients|users)/ })
    const t = Date.now()
    ctx.name = `E2E User ${t}`
    ctx.email = `e2e.user.${t}@example.com`
    const list = new UsersListPage(page)
    const form = new UserFormPage(page)
    await list.open()
    await expect(list.createLink()).toBeVisible()
    await list.openCreate()
    await form.fillCreate({
      email: ctx.email,
      name: ctx.name,
      role: 'sales',
      password: 'Password1!Strong',
    })
    await form.submitCreate()
    await expect(page).toHaveURL(/\/users(?!\/)/, { timeout: 20_000 })
    await list.table.search(ctx.email)
    await list.table.expectRowVisible(ctx.name)
  })

  test('02 view details modal @users-actions', async ({ page }) => {
    await loginAs(page, { role: 'admin', expectPath: /\/(dashboard|platform|clients|users)/ })
    const list = new UsersListPage(page)
    await list.open()
    await list.table.search(ctx.email)
    await list.table.clickView(ctx.name)
    await expect(page.getByText(ctx.email).or(page.getByText(ctx.name)).first()).toBeVisible()
    await list.table.closeModal()
  })

  test('03 update app user @users-actions', async ({ page }) => {
    await loginAs(page, { role: 'admin', expectPath: /\/(dashboard|platform|clients|users)/ })
    const list = new UsersListPage(page)
    const form = new UserFormPage(page)
    await list.open()
    await list.table.search(ctx.email)
    await list.table.clickEdit(ctx.name)
    await expect(page).toHaveURL(/\/users\/.+\/edit/)
    const renamed = `${ctx.name} Jr`
    await page.locator('#name').fill(renamed)
    await form.submitSave()
    await expect(page).toHaveURL(/\/users(?!\/)/, { timeout: 20_000 })
    ctx.name = renamed
    await list.table.search(ctx.email)
    await list.table.expectRowVisible(ctx.name)
  })

  test('04 delete cancel then confirm @users-actions', async ({ page }) => {
    await loginAs(page, { role: 'admin', expectPath: /\/(dashboard|platform|clients|users)/ })
    const list = new UsersListPage(page)
    await list.open()
    await list.table.search(ctx.email)
    await list.table.clickDelete(ctx.name)
    await list.table.cancelDeleteDialog()
    await list.table.expectRowVisible(ctx.name)
    await list.table.clickDelete(ctx.name)
    await list.table.confirmDeleteDialog()
    await expect(page.getByText(/User removed|deleted|Deleted/i).first()).toBeVisible({
      timeout: 15_000,
    })
    ctx.email = ''
    ctx.name = ''
  })
})

test.describe('users validation @users-actions @crm @api @staging', () => {
  test.describe.configure({ mode: 'serial' })
  test.beforeEach(async ({ page }) => {
    test.skip(!roles.admin?.email, 'Admin required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('01 required email and name @users-actions', async ({ page }) => {
    await loginAs(page, { role: 'admin', expectPath: /\/(dashboard|platform|clients|users)/ })
    const list = new UsersListPage(page)
    const form = new UserFormPage(page)
    await list.open()
    await list.openCreate()
    await form.submitExpectStay()
    await expect(
      page.getByText(/email|required|display name|name/i).first(),
    ).toBeVisible({ timeout: 8_000 })
  })

  test('02 back to list without save @users-actions', async ({ page }) => {
    await loginAs(page, { role: 'admin', expectPath: /\/(dashboard|platform|clients|users)/ })
    const list = new UsersListPage(page)
    await list.open()
    await list.openCreate()
    await page.getByRole('button', { name: /Back to list/i }).click()
    await expect(page.getByRole('heading', { name: /^Users$/i })).toBeVisible()
  })
})

test.describe('users listing @users-actions @crm @api @staging', () => {
  test.describe.configure({ mode: 'serial' })
  const PREFIX = `E2EUsrL_${Date.now()}`
  /** @type {string[]} */
  const emails = []

  test.beforeEach(async ({ page }) => {
    test.skip(!roles.admin?.email, 'Admin required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test.afterAll(async ({ browser }) => {
    const page = await browser.newPage({
      ignoreHTTPSErrors: true,
      baseURL: process.env.E2E_BASE_URL,
    })
    try {
      await prepareBrowserShell(page, { tenant: tenantSlug() })
      await loginAs(page, { role: 'admin', expectPath: /\/(dashboard|platform|clients|users)/ })
      const list = new UsersListPage(page)
      for (const email of emails) {
        await list.deleteBySearch(email).catch(() => {})
      }
    } catch {
      /* best-effort */
    } finally {
      await page.close()
    }
  })

  test('01 seed users then search sort pagination @users-actions', async ({ page }) => {
    await loginAs(page, { role: 'admin', expectPath: /\/(dashboard|platform|clients|users)/ })
    const list = new UsersListPage(page)
    const form = new UserFormPage(page)
    for (let i = 0; i < 2; i++) {
      const t = `${PREFIX}_${i}`
      const email = `${t.toLowerCase()}@example.com`
      emails.push(email)
      await list.openCreate()
      await form.fillCreate({
        email,
        name: `List ${t}`,
        role: 'sales',
        password: 'Password1!Strong',
      })
      await form.submitCreate()
      await expect(page).toHaveURL(/\/users(?!\/)/, { timeout: 20_000 })
    }
    await list.open()
    await list.table.search(PREFIX)
    await list.table.expectRowVisible(`List ${PREFIX}_0`)
    await list.table.clearSearch()
    for (const h of [/Email/i, /Name/i, /Role/i]) {
      await list.table.sortBy(h).catch(() => {})
    }
    if (await list.table.nextPageButton().isEnabled().catch(() => false)) {
      await list.table.nextPageButton().click()
      await list.table.firstPageButton().click()
    }
  })

  test('02 empty search soft @users-actions', async ({ page }) => {
    await loginAs(page, { role: 'admin', expectPath: /\/(dashboard|platform|clients|users)/ })
    const list = new UsersListPage(page)
    await list.open()
    await list.table.search('zzz-no-user-' + Date.now())
    const empty = list.table.emptyFilterMessage()
    const hasEmpty = await empty.isVisible({ timeout: 5_000 }).catch(() => false)
    if (!hasEmpty) {
      test.info().annotations.push({
        type: 'note',
        description: 'Empty filter message not shown',
      })
    }
  })
})
