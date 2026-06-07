// @ts-check
import { expect, test } from '@playwright/test'
import { loginAs, resetLocalCrmStorage, goToNav } from './helpers.js'

test.describe('list pages and export modal', () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalCrmStorage(page)
    await loginAs(page)
  })

  const listPages = [
    { nav: 'Clients', title: 'Client directory', exportTitle: 'Clients' },
    { nav: 'Enquiries', title: 'Enquiry pipeline', exportTitle: 'Enquiries' },
    { nav: 'Quotations', title: 'Quotations', exportTitle: 'Quotations' },
    { nav: 'Invoices', title: 'Invoices', exportTitle: 'Invoices' },
    { nav: 'Shipments', title: 'Shipments', exportTitle: 'Shipments' },
    { nav: 'Users', title: 'Users', exportTitle: 'Users' },
  ]

  for (const { nav, title, exportTitle } of listPages) {
    test(`${nav}: Export opens filter modal`, async ({ page }) => {
      await goToNav(page, nav)
      await expect(page.getByRole('heading', { name: title }).first()).toBeVisible()
      await page.getByRole('button', { name: 'Export', exact: true }).click()
      await expect(page.getByRole('heading', { name: `Export ${exportTitle}` })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Download Excel file' })).toBeVisible()
      await page.getByRole('button', { name: 'Cancel' }).click()
    })
  }

  test('Reports: Export opens management report modal', async ({ page }) => {
    await goToNav(page, 'Reports')
    await page.getByRole('button', { name: 'Export', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Export management report' })).toBeVisible()
    await page.getByRole('button', { name: 'Cancel' }).click()
  })
})
