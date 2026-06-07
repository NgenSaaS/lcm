// @ts-check
import { expect, test } from '@playwright/test'
import { resetLocalCrmStorage } from './helpers.js'

test.describe('acceptance: auth shell', () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalCrmStorage(page)
  })

  test('login page renders', async ({ page }) => {
    await page.goto('/login')
    await expect(page.getByRole('heading', { name: /Welcome/i })).toBeVisible()
    await expect(page.getByLabel('Email address')).toBeVisible()
    await expect(page.getByLabel(/^Password/i)).toBeVisible()
  })

  test('demo user can sign in and reach dashboard', async ({ page }) => {
    await page.goto('/login')
    await page.getByLabel('Email address').fill('admin@demo.com')
    await page.getByLabel(/^Password/i).fill('demo')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page).toHaveURL(/\/dashboard/)
    await expect(page.getByRole('heading', { name: /Dashboard/i })).toBeVisible()
  })

  test('unknown email shows error', async ({ page }) => {
    await page.goto('/login')
    await page.getByLabel('Email address').fill('nope@example.com')
    await page.getByLabel(/^Password/i).fill('x')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByText(/No user with that email|Invalid credentials/i)).toBeVisible()
  })
})
