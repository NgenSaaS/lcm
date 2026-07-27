// @ts-check
import { dismissAppTourIfOpen } from './storage.js'

/** Click sidebar link by visible label (i18n English). */
export async function goToNav(page, label) {
  await dismissAppTourIfOpen(page)
  const byTestId = page.getByTestId(
    `nav-${String(label).toLowerCase().replace(/\s+/g, '-')}`,
  )
  if (await byTestId.isVisible({ timeout: 500 }).catch(() => false)) {
    await byTestId.click()
    return
  }
  await page.getByRole('link', { name: label, exact: true }).click()
}
