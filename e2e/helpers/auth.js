// @ts-check
import { expect } from '@playwright/test'
import { roles } from '../fixtures/roles.js'
import { dismissAppTourIfOpen } from './storage.js'
import { LoginPage } from '../pages/auth/LoginPage.js'

/**
 * @param {import('@playwright/test').Page} page
 * @param {{ email?: string, password?: string, role?: keyof typeof roles, expectPath?: RegExp, baseURL?: string }} [opts]
 */
export async function loginAs(page, opts = {}) {
  const fromRole = opts.role ? roles[opts.role] : null
  const email = opts.email ?? fromRole?.email ?? roles.admin.email
  const password = opts.password ?? fromRole?.password ?? roles.admin.password
  const login = new LoginPage(page)
  await login.goto(opts.baseURL)
  await login.signIn(email, password)
  const expectPath = opts.expectPath ?? /\/(dashboard|platform|portal)/
  await expect(page).toHaveURL(expectPath, { timeout: 40_000 })
  await dismissAppTourIfOpen(page)
  // Must not stick on the session gate
  await expect(page.getByText('Checking session…')).toHaveCount(0, { timeout: 10_000 })
  // Let Zustand persist settle so list pages leave skeleton state.
  await page.waitForTimeout(500)
}

export async function logout(page) {
  await dismissAppTourIfOpen(page)
  const btn = page.getByTestId('nav-logout')
  if (await btn.isVisible({ timeout: 1000 }).catch(() => false)) {
    await btn.click()
  } else {
    const staffLogout = page.getByRole('button', { name: /^Logout$/i })
    if (await staffLogout.isVisible({ timeout: 1500 }).catch(() => false)) {
      await staffLogout.click()
    } else {
      await page.getByRole('button', { name: /Sign out/i }).click()
    }
  }
  await expect(page).toHaveURL(/\/login/, { timeout: 15_000 })
}
