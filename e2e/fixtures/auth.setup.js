// @ts-check
/**
 * Optional auth.setup for storageState generation (api/staging).
 * Local CRM resets localStorage per test, so storageState is not used there.
 */
import { test as setup } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loginAs, prepareBrowserShell } from '../helpers/index.js'
import { roles, tenantSlug } from './roles.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const outDir = path.join(__dirname, '.auth')

setup('authenticate admin @api', async ({ page }) => {
  setup.skip(String(process.env.E2E_MODE || 'local') === 'local', 'local mode uses per-test login')
  void roles
  await prepareBrowserShell(page, { tenant: tenantSlug() })
  await loginAs(page, { role: 'admin' })
  await page.context().storageState({ path: path.join(outDir, 'admin.json') })
})
