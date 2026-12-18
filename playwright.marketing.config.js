// @ts-check
/** Playwright config — marketing product screenshots (manual / release only). */
import { defineConfig, devices } from '@playwright/test'

const localBase = String(process.env.CAPTURE_BASE_URL || 'http://127.0.0.1:5173').replace(/\/$/, '')
const useApi = String(process.env.CAPTURE_USE_API || '').trim() === '1'
const tenantSlug = String(process.env.E2E_TENANT_SLUG || (useApi ? 'alpha' : 'default')).trim()

// Ensure roles.js + resetLocalCrmStorage see local mode unless API capture.
if (!useApi && !process.env.E2E_MODE) {
  process.env.E2E_MODE = 'local'
}
if (!process.env.E2E_TENANT_SLUG) {
  process.env.E2E_TENANT_SLUG = tenantSlug
}

const viteEnv = useApi
  ? {
      ...process.env,
      VITE_LOCAL_CRM_ONLY: '',
      VITE_USE_BACKEND_API: 'true',
      VITE_API_BASE_URL: '',
      VITE_DEV_TENANT_SLUG: tenantSlug,
    }
  : {
      ...process.env,
      VITE_LOCAL_CRM_ONLY: 'true',
      VITE_USE_BACKEND_API: '',
      VITE_API_BASE_URL: '',
    }

export default defineConfig({
  testDir: 'e2e/marketing',
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    baseURL: localBase,
    ignoreHTTPSErrors: true,
    actionTimeout: 30_000,
    navigationTimeout: 45_000,
  },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5173',
    url: localBase,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: viteEnv,
  },
  projects: [{ name: 'marketing-capture', testMatch: 'capture-product-shots.spec.js' }],
})
