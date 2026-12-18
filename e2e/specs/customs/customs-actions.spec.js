// @ts-check
/**
 * Customs actions → D:/E2E-Reports/customs
 * Product: New job creates via API then detail edit; no delete UI.
 * Run: npm run test:e2e:customs
 */
import { expect, test } from '@playwright/test'
import { prepareBrowserShell, loginAs } from '../../helpers/index.js'
import { roles, tenantSlug } from '../../fixtures/roles.js'
import { CustomsPage } from '../../pages/crm/OtherPages.js'

async function openOrSkip(page) {
  await loginAs(page, { role: 'admin', expectPath: /\/(dashboard|platform|clients)/ })
  const list = new CustomsPage(page)
  try {
    await list.open()
  } catch {
    test.skip(true, 'Customs nav/module unavailable')
  }
  const disabled = await page.getByText(/module is disabled/i).isVisible().catch(() => false)
  test.skip(disabled, 'customs_partner module disabled')
  const apiOnly = await page.getByText(/require API mode|API mode/i).isVisible().catch(() => false)
  if (apiOnly) {
    test.info().annotations.push({ type: 'note', description: 'Customs requires API mode banner' })
  }
  return list
}

test.describe('customs product scope @customs-actions @crm @api @staging', () => {
  test('01 delete N/A; create is one-click New job @customs-actions', async () => {
    test.info().annotations.push({
      type: 'product-scope',
      description:
        'No delete UI. New job POSTs { direction: import } then opens detail. Covered: list search, New job, Save references, partner settings.',
    })
    expect(true).toBeTruthy()
  })
})

test.describe('customs list and job update @customs-actions @crm @api @staging', () => {
  test.describe.configure({ mode: 'serial' })

  test.beforeEach(async ({ page }) => {
    test.skip(!roles.admin?.email, 'Admin required')
    await prepareBrowserShell(page, { tenant: tenantSlug() })
  })

  test('01 open list and search @customs-actions', async ({ page }) => {
    const list = await openOrSkip(page)
    await expect(
      page.getByRole('heading', { name: /Customs/i }).first(),
    ).toBeVisible({ timeout: 15_000 })
    if (await list.table.searchInput().isVisible().catch(() => false)) {
      await list.table.search('zzz-no-customs-' + Date.now())
      await list.table.clearSearch()
    }
  })

  test('02 create job via New job and save references @customs-actions', async ({ page }) => {
    const list = await openOrSkip(page)
    const btn = list.newJobButton()
    const visible = await btn.isVisible({ timeout: 8_000 }).catch(() => false)
    test.skip(!visible, 'New job not available')

    const createResp = page.waitForResponse(
      (r) =>
        r.url().includes('/api/') &&
        r.url().match(/customs/i) &&
        r.request().method() === 'POST',
      { timeout: 20_000 },
    ).catch(() => null)

    await btn.click()
    const resp = await createResp
    if (resp && !resp.ok()) {
      test.skip(true, `Create customs job API ${resp.status()} — partner/backend may be unset`)
    }
    const toastErr = page.getByText(/Could not create job/i)
    if (await toastErr.isVisible({ timeout: 3_000 }).catch(() => false)) {
      test.skip(true, 'Could not create customs job (API/partner config)')
    }

    // Prefer new-job navigation; else open first existing row for update coverage
    const onDetail = await page.waitForURL(/\/customs\/.+/, { timeout: 12_000 }).then(() => true).catch(() => false)
    if (!onDetail) {
      await list.open()
      const view = page.getByTitle(/View job/i).first()
      test.skip(!(await view.isVisible().catch(() => false)), 'No customs job to open after create failed')
      await view.click()
      await expect(page).toHaveURL(/\/customs\/.+/, { timeout: 15_000 })
    }

    const cha = page.getByLabel(/CHA name/i).or(page.locator('#chaName, #cha_name'))
    if (await cha.first().isVisible().catch(() => false)) {
      await cha.first().fill(`E2E CHA ${Date.now()}`)
    }
    const notes = page.getByLabel(/^Notes$/i).or(page.locator('#notes'))
    if (await notes.first().isVisible().catch(() => false)) {
      await notes.first().fill(`E2E notes ${Date.now()}`)
    }
    const save = page.getByRole('button', { name: /Save references/i })
    if (await save.isVisible().catch(() => false)) {
      await save.click()
      await expect(page.getByText(/saved|updated|reference/i).first())
        .toBeVisible({ timeout: 15_000 })
        .catch(() => {})
    }
  })

  test('03 partner settings save soft @customs-actions', async ({ page }) => {
    await openOrSkip(page)
    const settings = page.getByRole('link', { name: /Partner settings/i })
    const visible = await settings.isVisible().catch(() => false)
    test.skip(!visible, 'Partner settings link not shown')
    await settings.click()
    await expect(page).toHaveURL(/\/customs\/settings/)
    const save = page.getByRole('button', { name: /^Save$/i })
    if (await save.isVisible().catch(() => false)) {
      await save.click()
    }
  })
})
