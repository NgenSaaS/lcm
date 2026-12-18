// @ts-check

const TOUR_STORAGE_KEY = 'logistics-crm-app-tour-completed'
const TOUR_ROLES = ['admin', 'sales', 'pricing', 'boss', 'client_portal']

/** Reset browser CRM storage so each local test starts from demo seed. */
export async function resetLocalCrmStorage(page) {
  if (String(process.env.E2E_MODE || 'local').toLowerCase() !== 'local') {
    await prepareBrowserShell(page)
    return
  }
  await page.goto('/login', { waitUntil: 'domcontentloaded' })
  await page.evaluate(
    ({ tourKey, roles }) => {
      localStorage.removeItem('logistics-crm-storage')
      localStorage.removeItem('logistics-crm-users.json')
      localStorage.removeItem('lcm_dev_tenant_slug')
      const tourMap = Object.fromEntries(roles.map((r) => [r, true]))
      localStorage.setItem(tourKey, JSON.stringify(tourMap))
    },
    { tourKey: TOUR_STORAGE_KEY, roles: TOUR_ROLES },
  )
  await page.reload({ waitUntil: 'domcontentloaded' })
}

/** Mark tour complete + optional tenant slug without wiping auth (api/staging). */
export async function prepareBrowserShell(page, { tenant } = {}) {
  await page.goto('/login', { waitUntil: 'domcontentloaded' })
  await page.evaluate(
    ({ tourKey, roles, tenantSlug }) => {
      const tourMap = Object.fromEntries(roles.map((r) => [r, true]))
      localStorage.setItem(tourKey, JSON.stringify(tourMap))
      if (tenantSlug) localStorage.setItem('lcm_dev_tenant_slug', tenantSlug)
    },
    { tourKey: TOUR_STORAGE_KEY, roles: TOUR_ROLES, tenantSlug: tenant || '' },
  )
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
  await page.getByRole('button', { name: 'Close tour' }).click({ timeout: 3000 }).catch(() => {})
}
