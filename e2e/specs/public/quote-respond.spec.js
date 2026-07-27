// @ts-check
import { test } from '@playwright/test'
import { QuoteRespondPage } from '../../pages/public/QuoteRespondPage.js'

test.describe('public quote respond @api @staging', () => {
  test('loads respond page when token provided @api @staging', async ({ page }) => {
    const id = process.env.E2E_QUOTE_RESPOND_ID
    const token = process.env.E2E_QUOTE_RESPOND_TOKEN
    test.skip(!id || !token, 'Set E2E_QUOTE_RESPOND_ID and E2E_QUOTE_RESPOND_TOKEN')
    const respond = new QuoteRespondPage(page)
    await respond.goto(id, token)
    await respond.expectLoaded()
  })
})
