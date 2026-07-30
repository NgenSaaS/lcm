// @ts-check
import { expect } from '@playwright/test'
import {
  requireDemoRole,
  tenantSlug,
  tenantBaseUrl,
  platformBaseUrl,
} from '../fixtures/roles.js'
import { loginAs, logout } from './auth.js'
import { dismissAppTourIfOpen } from './storage.js'

const DEFAULT_PAUSE_MS = Number(process.env.E2E_DEMO_PAUSE_MS || 2800)
const HEADING_DWELL_MS = Number(process.env.E2E_DEMO_HEADING_DWELL_MS || 3500)
const TABLE_DWELL_MS = Number(process.env.E2E_DEMO_TABLE_DWELL_MS || 4000)
const MODAL_HOLD_MS = Number(process.env.E2E_DEMO_MODAL_HOLD_MS || 4000)
const LOGIN_SETTLE_MS = Number(process.env.E2E_DEMO_LOGIN_SETTLE_MS || 2500)
const HIGHLIGHT_ON = String(process.env.E2E_DEMO_HIGHLIGHT || '').trim() === '1'

function applyCalmAppearance(state) {
  state.themeId = 'freightDesk'
  state.chromeTheme = 'freightDesk'
  state.colorMode = 'light'
  state.density = 'comfortable'
  state.animationSpeed = 'slow'
  return state
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {string} [origin]
 */
async function prepareDemoShellAt(page, origin) {
  await page.emulateMedia({ reducedMotion: 'reduce' }).catch(() => {})
  await page.addInitScript(() => {
    try {
      document.documentElement.style.setProperty('scroll-behavior', 'auto')
      localStorage.setItem(
        'logistics-crm-app-tour-completed',
        JSON.stringify({
          admin: true,
          sales: true,
          pricing: true,
          boss: true,
          client_portal: true,
        }),
      )
      const raw = localStorage.getItem('logistics-crm-storage')
      let state = {}
      if (raw) {
        try {
          state = JSON.parse(raw)?.state || JSON.parse(raw) || {}
        } catch {
          state = {}
        }
      }
      state.themeId = 'freightDesk'
      state.chromeTheme = 'freightDesk'
      state.colorMode = 'light'
      state.density = 'comfortable'
      state.animationSpeed = 'slow'
      localStorage.setItem(
        'logistics-crm-storage',
        JSON.stringify({ state, version: 15 }),
      )
    } catch {
      /* ignore */
    }
  })

  const start = origin
    ? `${String(origin).replace(/\/$/, '')}/login`
    : '/login'
  await page.goto(start, { waitUntil: 'domcontentloaded' })
  await page.evaluate(
    ({ tourKey, roles, tenantSlug: slug }) => {
      const tourMap = Object.fromEntries(roles.map((r) => [r, true]))
      localStorage.setItem(tourKey, JSON.stringify(tourMap))
      if (slug) localStorage.setItem('lcm_dev_tenant_slug', slug)
      try {
        const raw = localStorage.getItem('logistics-crm-storage')
        let parsed = raw ? JSON.parse(raw) : { state: {}, version: 15 }
        const state = parsed.state || parsed || {}
        state.themeId = 'freightDesk'
        state.chromeTheme = 'freightDesk'
        state.colorMode = 'light'
        state.density = 'comfortable'
        state.animationSpeed = 'slow'
        localStorage.setItem(
          'logistics-crm-storage',
          JSON.stringify({ state, version: parsed.version ?? 15 }),
        )
      } catch {
        /* ignore */
      }
    },
    {
      tourKey: 'logistics-crm-app-tour-completed',
      roles: ['admin', 'sales', 'pricing', 'boss', 'client_portal'],
      tenantSlug: tenantSlug(),
    },
  )
}

/**
 * Lock Freight Desk + calm motion before first paint; mark tour complete.
 * @param {import('@playwright/test').Page} page
 * @param {{ host?: 'tenant'|'platform' }} [opts]
 */
export async function prepareDemoShell(page, opts = {}) {
  const origin =
    opts.host === 'platform' ? platformBaseUrl() || tenantBaseUrl() : tenantBaseUrl()
  await prepareDemoShellAt(page, origin || undefined)
}

/**
 * Wait until skeletons / session gate clear, then pause for camera readability.
 * @param {import('@playwright/test').Page} page
 * @param {number} [extraMs]
 */
export async function waitForDemoReady(page, extraMs = DEFAULT_PAUSE_MS) {
  await expect(page.getByText('Checking session…')).toHaveCount(0, { timeout: 20_000 }).catch(() => {})
  // Never wait for networkidle — SPA polling / websockets can hang forever.
  await page
    .locator('.animate-pulse, [data-skeleton], [aria-busy="true"]')
    .first()
    .waitFor({ state: 'hidden', timeout: 8_000 })
    .catch(() => {})
  await page.waitForLoadState('domcontentloaded', { timeout: 8_000 }).catch(() => {})
  await demoPause(page, extraMs)
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {number} [ms]
 */
export async function demoPause(page, ms = DEFAULT_PAUSE_MS) {
  await page.waitForTimeout(ms)
}

/**
 * Optional outline (off by default — causes strobing on camera).
 * @param {import('@playwright/test').Locator} locator
 * @param {number} [ms]
 */
export async function demoHighlight(locator, ms = 800) {
  if (!HIGHLIGHT_ON) return
  const handle = await locator.elementHandle().catch(() => null)
  if (!handle) return
  await handle.evaluate((el) => {
    el.setAttribute('data-demo-highlight', '1')
    el.style.outline = '3px solid #0ea5e9'
    el.style.outlineOffset = '4px'
  })
  await locator.page().waitForTimeout(ms)
  await handle.evaluate((el) => {
    el.removeAttribute('data-demo-highlight')
    el.style.outline = ''
    el.style.outlineOffset = ''
  })
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').Locator} locator
 */
export async function demoScrollIntoView(page, locator) {
  await locator.scrollIntoViewIfNeeded().catch(() => {})
  await demoPause(page, Math.min(1200, DEFAULT_PAUSE_MS / 2))
}

/**
 * Dismiss Sonner toasts if they obscure the viewport.
 * @param {import('@playwright/test').Page} page
 */
export async function dismissToasts(page) {
  const closeButtons = page.locator('[data-sonner-toast] button')
  const n = await closeButtons.count().catch(() => 0)
  for (let i = 0; i < Math.min(n, 5); i += 1) {
    await closeButtons.nth(i).click({ timeout: 500 }).catch(() => {})
  }
}

/**
 * Close detail modals / drawers so sidebar clicks are not intercepted.
 * @param {import('@playwright/test').Page} page
 */
export async function dismissModals(page) {
  await dismissAppTourIfOpen(page)
  for (let i = 0; i < 3; i += 1) {
    const dialog = page.getByRole('dialog')
    if (!(await dialog.first().isVisible({ timeout: 400 }).catch(() => false))) break
    const closeBtn = dialog
      .first()
      .getByRole('button', { name: /Close|Cancel|×/i })
      .or(dialog.first().locator('button[aria-label*="Close" i]'))
      .first()
    if (await closeBtn.isVisible({ timeout: 400 }).catch(() => false)) {
      await closeBtn.click({ force: true }).catch(() => {})
    } else {
      await page.keyboard.press('Escape')
    }
    await page.waitForTimeout(400)
  }
  await page.keyboard.press('Escape').catch(() => {})
  await dismissToasts(page)
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {'admin'|'boss'|'sales'|'pricing'|'platform'|'portal'} role
 * @param {{ expectPath?: RegExp, baseURL?: string }} [opts]
 */
export async function loginAsDemo(page, role, opts = {}) {
  const creds = requireDemoRole(role)
  const expectPath =
    opts.expectPath ||
    (role === 'portal'
      ? /\/portal/
      : role === 'platform'
        ? /\/(platform|dashboard)/
        : /\/(dashboard|platform)/)
  const baseURL =
    opts.baseURL ||
    (role === 'platform' ? platformBaseUrl() : tenantBaseUrl()) ||
    undefined
  if (baseURL) {
    await prepareDemoShellAt(page, baseURL)
  }
  await loginAs(page, { ...creds, expectPath, baseURL })
  await dismissAppTourIfOpen(page)
  await dismissToasts(page)
  // Clear forced change-password gate for portal if it appears briefly
  if (role === 'portal' && /change-password/i.test(page.url())) {
    throw new Error(
      'Portal user must_change_password is set — re-run ensure_demo_portal_user.py with a fixed password.',
    )
  }
  await waitForDemoReady(page, LOGIN_SETTLE_MS)
}

/**
 * @param {import('@playwright/test').Page} page
 */
export async function logoutDemo(page) {
  await dismissModals(page)
  await dismissToasts(page)
  await logout(page)
  await demoPause(page, Math.max(1500, DEFAULT_PAUSE_MS / 2))
}

/**
 * Prefer curated sample rows over bulk noise for readable on-camera text.
 * @param {import('@playwright/test').Page} page
 */
async function pickReadableRow(page) {
  const dataRows = page.locator(
    'table tbody tr:not([aria-hidden="true"]):not(.crm-data-table__spacer)',
  )
  const sample = dataRows
    .filter({ hasNotText: /Bulk Demo/i })
    .filter({ hasText: /Sample|Acme|Freight|Alpha|Chicago|Singapore|Rotterdam/i })
    .first()
  if (await sample.isVisible({ timeout: 2_000 }).catch(() => false)) return sample
  const nonBulk = dataRows.filter({ hasNotText: /Bulk Demo/i }).first()
  if (await nonBulk.isVisible({ timeout: 1_500 }).catch(() => false)) return nonBulk
  return dataRows.first()
}

/**
 * Open a list row, hold the detail for camera, then close.
 * @param {import('@playwright/test').Page} page
 * @param {RegExp} [rowLink]
 */
export async function openFirstListRow(page, rowLink = /View|Open|Edit/i) {
  await waitForDemoReady(page, Math.min(2000, DEFAULT_PAUSE_MS))
  const row = await pickReadableRow(page)
  if (!(await row.isVisible({ timeout: 8_000 }).catch(() => false))) {
    await demoPause(page, TABLE_DWELL_MS)
    return false
  }
  await demoScrollIntoView(page, row)
  await demoPause(page, 1200)
  await demoHighlight(row, 600)
  const action = row
    .getByRole('button', { name: rowLink })
    .or(row.getByRole('link', { name: rowLink }))
    .or(row.locator('button[title*="View" i], button[title*="Edit" i], a[href]'))
    .first()
  if (await action.isVisible({ timeout: 2_500 }).catch(() => false)) {
    await action.click({ force: true })
    await demoPause(page, MODAL_HOLD_MS)
    const dialog = page.getByRole('dialog')
    if (await dialog.first().isVisible({ timeout: 1_500 }).catch(() => false)) {
      await demoPause(page, 1500)
    }
    await dismissModals(page)
    await demoPause(page, 800)
    return true
  }
  // No safe action control — dwell on the row without clicking spacer/virtual rows.
  await demoPause(page, TABLE_DWELL_MS)
  return false
}

/**
 * Soft assert heading visible for camera dwell (non-fatal if copy differs).
 * @param {import('@playwright/test').Page} page
 * @param {RegExp|string} name
 */
export async function dwellOnHeading(page, name) {
  await dismissModals(page)
  await waitForDemoReady(page, 800)
  const h = page.getByRole('heading', { name })
  if (await h.first().isVisible({ timeout: 8_000 }).catch(() => false)) {
    await demoScrollIntoView(page, h.first())
    await demoHighlight(h.first(), 700)
  }
  await demoPause(page, HEADING_DWELL_MS)
}

/**
 * Dwell on a populated table so company/ref text is readable.
 * @param {import('@playwright/test').Page} page
 */
export async function dwellOnTable(page) {
  await waitForDemoReady(page, 1000)
  const row = page.locator('table tbody tr').first()
  if (await row.isVisible({ timeout: 10_000 }).catch(() => false)) {
    await demoScrollIntoView(page, row)
    await demoPause(page, TABLE_DWELL_MS)
    return true
  }
  await demoPause(page, TABLE_DWELL_MS)
  return false
}

// silence unused helper lint if tree-shaken
void applyCalmAppearance
