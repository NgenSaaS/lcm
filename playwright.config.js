// @ts-check
import { defineConfig, devices } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const mode = String(process.env.E2E_MODE || 'local').toLowerCase()
const stagingBase = String(process.env.E2E_BASE_URL || '').trim()

const localBase = 'http://127.0.0.1:5173'

/** @type {import('@playwright/test').PlaywrightTestConfig['webServer']} */
let webServer
if (mode === 'local') {
  webServer = {
    command: 'npm run dev -- --host 127.0.0.1 --port 5173',
    url: localBase,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      ...process.env,
      VITE_LOCAL_CRM_ONLY: 'true',
      VITE_USE_BACKEND_API: '',
      VITE_API_BASE_URL: '',
    },
  }
} else if (mode === 'api') {
  webServer = {
    command: 'npm run dev -- --host 127.0.0.1 --port 5173',
    url: localBase,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      ...process.env,
      VITE_LOCAL_CRM_ONLY: '',
      VITE_USE_BACKEND_API: 'true',
      VITE_API_BASE_URL: '',
      VITE_DEV_TENANT_SLUG: process.env.E2E_TENANT_SLUG || 'default',
    },
  }
}

/** @type {import('@playwright/test').Project[]} */
const projects = []
if (mode === 'local') {
  projects.push({
    name: 'local-crm',
    testDir: path.join(__dirname, 'e2e/specs'),
    grepInvert: /@api|@staging/,
    use: { ...devices['Desktop Chrome'], baseURL: localBase },
  })
} else if (mode === 'api') {
  projects.push({
    name: 'api-local',
    testDir: path.join(__dirname, 'e2e/specs'),
    grep: /@api/,
    timeout: 90_000,
    use: { ...devices['Desktop Chrome'], baseURL: localBase },
  })
} else if (mode === 'staging') {
  projects.push({
    name: 'staging',
    testDir: path.join(__dirname, 'e2e/specs'),
    grep: /@smoke|@staging|@remote/,
    timeout: 90_000,
    use: {
      ...devices['Desktop Chrome'],
      baseURL: stagingBase || localBase,
    },
  })
} else {
  throw new Error(`Unknown E2E_MODE="${mode}". Use local | api | staging.`)
}

export default defineConfig({
  testDir: './e2e/specs',
  fullyParallel: mode === 'local',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: mode === 'local' ? (process.env.CI ? 2 : 2) : 1,
  timeout: 90_000,
  globalSetup: path.join(__dirname, 'e2e/global-setup.js'),
  reporter: [
    ['list'],
    ['html', { open: process.env.CI ? 'never' : 'on-failure', outputFolder: 'playwright-report' }],
  ],
  use: {
    baseURL: mode === 'staging' ? stagingBase || localBase : localBase,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: 20_000,
    navigationTimeout: 30_000,
  },
  webServer,
  projects,
})
