// @ts-check
import { expect } from '@playwright/test'

const TOUR_STORAGE_KEY = 'logistics-crm-app-tour-completed'
const TOUR_ROLES = ['admin', 'sales', 'pricing', 'boss', 'client_portal']

/** Reset browser CRM storage so each test starts from demo seed. */
export async function resetLocalCrmStorage(page) {
  await page.goto('/login', { waitUntil: 'domcontentloaded' })
  await page.evaluate(
    ({ tourKey, roles }) => {
      localStorage.removeItem('logistics-crm-storage')
      localStorage.removeItem('logistics-crm-users.json')
      const tourMap = Object.fromEntries(roles.map((r) => [r, true]))
      localStorage.setItem(tourKey, JSON.stringify(tourMap))
    },
    { tourKey: TOUR_STORAGE_KEY, roles: TOUR_ROLES },
  )
  await page.reload({ waitUntil: 'domcontentloaded' })
}

/** Dismiss guided tour overlay if it is blocking clicks. */
export async function dismissAppTourIfOpen(page) {
  const dialog = page.getByRole('dialog', { name: /.+/ })
  if (!(await dialog.isVisible({ timeout: 800 }).catch(() => false))) return
  const skip = page.getByRole('button', { name: 'Skip' })
  if (await skip.isVisible({ timeout: 500 }).catch(() => false)) {
    await skip.click()
    return
  }
  await page.getByRole('button', { name: 'Close tour' }).click({ timeout: 3000 })
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {{ email?: string, password?: string }} [opts]
 */
export async function loginAs(page, opts = {}) {
  const email = opts.email ?? 'admin@demo.com'
  const password = opts.password ?? 'demo'
  await page.goto('/login', { waitUntil: 'domcontentloaded' })
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel(/^Password/i).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 20_000 })
  await dismissAppTourIfOpen(page)
}

/** Click sidebar link by visible label (i18n English). */
export async function goToNav(page, label) {
  await dismissAppTourIfOpen(page)
  await page.getByRole('link', { name: label, exact: true }).click()
}
