// @ts-check
/**
 * Capture real app screenshots for ngensaas.shop marketing.
 * Run: npm run marketing:capture
 * API + alpha: CAPTURE_USE_API=1 E2E_TENANT_SLUG=alpha (+ portal env vars)
 */
import fs from 'node:fs'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { prepareBrowserShell } from '../helpers/storage.js'
import { loginAs } from '../helpers/auth.js'
import { dismissModals, dismissToasts, waitForDemoReady } from '../helpers/demo.js'
import { roles, tenantSlug } from '../fixtures/roles.js'

const OUT_DIR = path.resolve(
  process.env.CAPTURE_RAW_DIR || 'artifacts/marketing-capture',
)

/** Staff list routes (sales user). */
const STAFF_SHOTS = [
  { id: 'enquiries', path: '/enquiries' },
  { id: 'quotations', path: '/quotations' },
  { id: 'invoices', path: '/invoices' },
  { id: 'clients', path: '/clients' },
]

async function hideEphemeralUi(page) {
  await page
    .addStyleTag({
      content: `
      [data-sonner-toaster], .fixed.bottom-6.right-6 { display: none !important; }
    `,
    })
    .catch(() => {})
}

async function waitForListReady(page) {
  await dismissModals(page)
  await dismissToasts(page)
  await page
    .locator('.animate-pulse, [data-skeleton]')
    .first()
    .waitFor({ state: 'hidden', timeout: 12_000 })
    .catch(() => {})
  await page
    .locator('table tbody tr, [role="row"], main')
    .first()
    .waitFor({ state: 'visible', timeout: 20_000 })
    .catch(() => {})
  await page.waitForTimeout(800)
}

async function captureRoute(page, id, routePath) {
  await page.goto(routePath, { waitUntil: 'domcontentloaded' })
  await waitForDemoReady(page, 800)
  await hideEphemeralUi(page)
  await waitForListReady(page)
  const outPath = path.join(OUT_DIR, `${id}.png`)
  await page.screenshot({ path: outPath, fullPage: false, animations: 'disabled' })
  return outPath
}

test.describe('marketing product captures', () => {
  test.beforeAll(() => {
    fs.mkdirSync(OUT_DIR, { recursive: true })
  })

  test('capture staff and portal routes @marketing-capture', async ({ page }) => {
    test.setTimeout(240_000)
    await page.setViewportSize({ width: 1440, height: 900 })
    await prepareBrowserShell(page, { tenant: tenantSlug() })

    await loginAs(page, {
      email: roles.sales.email,
      password: roles.sales.password,
      expectPath: /\/(dashboard|enquiries|platform|clients)/,
    })
    await hideEphemeralUi(page)

    for (const shot of STAFF_SHOTS) {
      const outPath = await captureRoute(page, shot.id, shot.path)
      test.info().attachments.push({ name: shot.id, path: outPath, contentType: 'image/png' })
    }

    await captureRoute(page, 'hero-app', '/enquiries')

    if (roles.portal.email && roles.portal.password) {
      await page.goto('/login', { waitUntil: 'domcontentloaded' })
      await prepareBrowserShell(page, { tenant: tenantSlug() })
      await loginAs(page, {
        email: roles.portal.email,
        password: roles.portal.password,
        expectPath: /\/portal/,
      })
      await hideEphemeralUi(page)
      await captureRoute(page, 'portal', '/portal/quotations')
    } else {
      // Local CRM has no portal user — reuse quotations as portal stand-in until API seed.
      const quotes = path.join(OUT_DIR, 'quotations.png')
      const portalOut = path.join(OUT_DIR, 'portal.png')
      expect(fs.existsSync(quotes)).toBeTruthy()
      fs.copyFileSync(quotes, portalOut)
      test.info().annotations.push({
        type: 'note',
        description:
          'Portal capture skipped (no E2E_PORTAL_*). Copied quotations.png → portal.png. Re-run with CAPTURE_USE_API=1 + alpha portal creds for a real portal shot.',
      })
    }
  })
})
