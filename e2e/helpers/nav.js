// @ts-check
import { dismissAppTourIfOpen } from './storage.js'

/** Labels whose testids follow the route path, not the English label. */
const NAV_TESTID_BY_LABEL = {
  'Accounting sync': 'nav-accounting-settings',
  'Accounting connection': 'nav-accounting-settings',
  'Bulk import': 'nav-import-upload',
  'Import jobs': 'nav-import-jobs',
  'Doc ingest': 'nav-ingest',
  'Upload documents': 'nav-ingest',
}

/** Click sidebar link by visible label (i18n English). */
export async function goToNav(page, label) {
  await dismissAppTourIfOpen(page)
  const testId =
    NAV_TESTID_BY_LABEL[label] ||
    `nav-${String(label).toLowerCase().replace(/\s+/g, '-')}`
  const byTestId = page.getByTestId(testId)
  if (await byTestId.isVisible({ timeout: 500 }).catch(() => false)) {
    await byTestId.click()
    return
  }
  await page.getByRole('link', { name: label, exact: true }).click()
}
