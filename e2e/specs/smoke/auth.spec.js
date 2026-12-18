// @ts-check
import { expect, test } from '@playwright/test'
import { resetLocalCrmStorage, loginAs, logout } from '../../helpers/index.js'
import { LoginPage } from '../../pages/auth/LoginPage.js'
import { roles } from '../../fixtures/roles.js'

test.describe('acceptance: auth shell @smoke', () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalCrmStorage(page)
  })

  test('login page renders @smoke', async ({ page }) => {
    const login = new LoginPage(page)
    await login.goto()
    await expect(page.getByRole('heading', { name: /Welcome/i })).toBeVisible()
    await expect(login.email()).toBeVisible()
    await expect(login.password()).toBeVisible()
  })

  test('demo user can sign in and reach dashboard @smoke @remote', async ({ page }) => {
    await loginAs(page, { role: 'admin' })
    await expect(page.getByRole('heading', { name: /Dashboard/i })).toBeVisible()
  })

  test('unknown email shows error @smoke', async ({ page }) => {
    test.skip(String(process.env.E2E_MODE || 'local') !== 'local', 'Local CRM error copy only')
    const login = new LoginPage(page)
    await login.goto()
    await login.signIn('nope@example.com', 'x')
    await expect(page.getByText(/No user with that email|Invalid credentials/i)).toBeVisible({
      timeout: 10_000,
    })
  })

  test('logout returns to login @smoke', async ({ page }) => {
    await loginAs(page, { email: roles.admin.email, password: roles.admin.password })
    await logout(page)
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  })
})
