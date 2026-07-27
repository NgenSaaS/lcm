// @ts-check
import { expect, test } from '@playwright/test'
import { loginAs, resetLocalCrmStorage, goToNav } from '../../helpers/index.js'

test.describe('list export @crm', () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalCrmStorage(page)
    await loginAs(page)
  })

  const listPages = [
    { nav: 'Clients', title: 'Client directory', exportTitle: 'Clients' },
    { nav: 'Enquiries', title: 'Enquiry pipeline', exportTitle: 'Enquiries' },
    { nav: 'Quotations', title: 'Quotations', exportTitle: 'Quotations' },
    { nav: 'Invoices', title: 'Invoices', exportTitle: 'Invoices' },
    { nav: 'Users', title: 'Users', exportTitle: 'Users' },
  ]

  for (const { nav, title, exportTitle } of listPages) {
    test(`${nav}: Export opens filter modal @crm`, async ({ page }) => {
      await goToNav(page, nav)
      await expect(page.getByRole('heading', { name: title }).first()).toBeVisible()
      await page.getByRole('button', { name: 'Export', exact: true }).click()
      await expect(page.getByRole('heading', { name: `Export ${exportTitle}` })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Download Excel file' })).toBeVisible()
      await page.getByRole('button', { name: 'Cancel' }).click()
    })
  }

  test('Shipments: page renders (export requires API) @crm', async ({ page }) => {
    await goToNav(page, 'Shipments')
    await expect(page.getByText(/Shipments/i).first()).toBeVisible()
  })

  test('Clients: Download Excel fires download @crm @smoke', async ({ page }) => {
    await goToNav(page, 'Clients')
    await page.getByRole('button', { name: 'Export', exact: true }).click()
    const downloadPromise = page.waitForEvent('download', { timeout: 20_000 })
    await page.getByTestId('export-download').or(page.getByRole('button', { name: 'Download Excel file' })).click()
    const download = await downloadPromise
  expect(download.suggestedFilename()).toMatch(/\.(xlsx?|csv)$/i)
  })

  test('Reports: Export opens management report modal @crm', async ({ page }) => {
    await goToNav(page, 'Reports')
    await page.getByRole('button', { name: 'Export', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Export management report' })).toBeVisible()
    await page.getByRole('button', { name: 'Cancel' }).click()
  })
})
