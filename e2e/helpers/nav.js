// @ts-check
import { dismissAppTourIfOpen } from './storage.js'

/** Labels whose testids follow the route path, not the English label. */
const NAV_TESTID_BY_LABEL = {
  'Accounting sync': 'nav-accounting-settings',
  'Accounting connection': 'nav-accounting-settings',
  'Bulk import': 'nav-import-upload',
  'Data import': 'nav-import-upload',
  'Doc ingest': 'nav-ingest',
  'Upload documents': 'nav-ingest',
}

/** Click sidebar link by visible label (i18n English). */
export async function goToNav(page, label) {
  await dismissAppTourIfOpen(page)
  const testId =
    NAV_TESTID_BY_LABEL[label] ||
    `nav-${String(label).toLowerCase().replace(/\s+/g, '-')}`
  if (label === 'Import jobs') {
    // One "Data import" sidebar item; past jobs are linked from its page.
    await goToNav(page, 'Data import')
    await page.getByRole('link', { name: /View import jobs/i }).click()
    return
  }
  const byTestId = page.getByTestId(testId)
  if (!(await byTestId.isVisible({ timeout: 500 }).catch(() => false))) {
    await expandSidebarAdmin(page)
  }
  if (await byTestId.isVisible({ timeout: 500 }).catch(() => false)) {
    await byTestId.click()
    return
  }
  await page.getByRole('link', { name: label, exact: true }).click()
}

/** Open the collapsible ADMIN sidebar group when it is closed. */
export async function expandSidebarAdmin(page) {
  const toggle = page.getByTestId('nav-group-admin-toggle')
  if (!(await toggle.isVisible({ timeout: 500 }).catch(() => false))) return
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
}
