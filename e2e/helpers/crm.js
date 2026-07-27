// @ts-check
/**
 * Shared factory: create a client then return company label for select options.
 * @param {import('@playwright/test').Page} page
 * @param {string} company
 */
import { expect } from '@playwright/test'
import { ClientsListPage, ClientFormPage } from '../pages/crm/ClientsPages.js'

export async function createClientNamed(page, company) {
  const list = new ClientsListPage(page)
  const form = new ClientFormPage(page)
  await list.open()
  await list.openCreate()
  await form.fillMinimal({
    clientName: 'E2E Contact',
    companyName: company,
    email: `e2e-${Date.now()}@example.com`,
    phone: '+1-555-0100',
  })
  await form.submitCreate()
  await expect(page).toHaveURL(/\/clients/)
  await expect(page.getByRole('link', { name: 'Create client' })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText(company).first()).toBeVisible({ timeout: 20_000 })
  return company
}
