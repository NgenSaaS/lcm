// @ts-check
import { defineConfig, devices } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const mode = String(process.env.E2E_MODE || 'local').toLowerCase()
const stagingBase = String(process.env.E2E_BASE_URL || '').trim()
const tenantRemoteBase = String(
  process.env.E2E_TENANT_BASE_URL || process.env.E2E_BASE_URL || '',
).trim()
const remoteDemo = mode === 'demo' && Boolean(tenantRemoteBase)

const localBase = 'http://127.0.0.1:5173'
const demoBase = remoteDemo ? tenantRemoteBase.replace(/\/$/, '') : localBase

const apiViteEnv = {
  ...process.env,
  VITE_LOCAL_CRM_ONLY: '',
  VITE_USE_BACKEND_API: 'true',
  VITE_API_BASE_URL: '',
  VITE_DEV_TENANT_SLUG: process.env.E2E_TENANT_SLUG || 'default',
}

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
    env: apiViteEnv,
  }
} else if (mode === 'demo') {
  if (!remoteDemo) {
    webServer = {
      command: 'npm run dev -- --host 127.0.0.1 --port 5173',
      url: localBase,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        ...apiViteEnv,
        VITE_DEMO_MODE: 'true',
      },
    }
  }
}

/** Desktop Chrome at 1080p for stakeholder presentation captures. */
const demoViewport = {
  ...devices['Desktop Chrome'],
  viewport: { width: 1920, height: 1080 },
  deviceScaleFactor: 1,
  launchOptions: {
    ...(devices['Desktop Chrome'].launchOptions || {}),
    slowMo: Number(process.env.E2E_DEMO_SLOWMO || 900),
  },
}

/** @type {import('@playwright/test').Project[]} */
const projects = []
if (mode === 'local') {
  projects.push({
    name: 'local-crm',
    testDir: path.join(__dirname, 'e2e/specs'),
    grepInvert: /@api|@staging|@demo/,
    use: { ...devices['Desktop Chrome'], baseURL: localBase },
  })
} else if (mode === 'api') {
  projects.push({
    name: 'api-local',
    testDir: path.join(__dirname, 'e2e/specs'),
    grep: /@api/,
    grepInvert: /@demo/,
    timeout: 90_000,
    use: { ...devices['Desktop Chrome'], baseURL: localBase },
  })
} else if (mode === 'demo') {
  projects.push({
    name: 'demo-stakeholders',
    testDir: path.join(__dirname, 'e2e/specs'),
    grep: /@demo/,
    timeout: 600_000,
    use: {
      ...demoViewport,
      baseURL: demoBase,
      ignoreHTTPSErrors: true,
      video: 'on',
      screenshot: 'on',
      trace: 'off',
      actionTimeout: 30_000,
      navigationTimeout: 45_000,
    },
  })
} else if (mode === 'staging') {
  projects.push({
    name: 'staging',
    testDir: path.join(__dirname, 'e2e/specs'),
    grep: /@smoke|@staging|@remote|@focus/,
    timeout: 90_000,
    use: {
      ...devices['Desktop Chrome'],
      baseURL: stagingBase || localBase,
    },
  })
} else if (mode === 'focus') {
  if (!stagingBase) {
    throw new Error('E2E_MODE=focus requires E2E_BASE_URL (e.g. https://alpha.exphosted.com:8443)')
  }
  projects.push({
    name: 'focus',
    testDir: path.join(__dirname, 'e2e/specs'),
    grep: /@focus/,
    timeout: 120_000,
    use: {
      ...devices['Desktop Chrome'],
      baseURL: stagingBase,
      ignoreHTTPSErrors: true,
    },
  })
} else {
  throw new Error(`Unknown E2E_MODE="${mode}". Use local | api | demo | staging | focus.`)
}

const isDemo = mode === 'demo'
const isFocus = mode === 'focus'

export default defineConfig({
  testDir: './e2e/specs',
  fullyParallel: mode === 'local',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: isDemo || mode !== 'local' ? 1 : process.env.CI ? 2 : 2,
  timeout: isDemo ? 600_000 : isFocus ? 120_000 : 90_000,
  globalSetup: path.join(__dirname, 'e2e/global-setup.js'),
  reporter: [
    ['list'],
    [
      'html',
      {
        open: process.env.CI || isDemo || isFocus ? 'never' : 'on-failure',
        outputFolder: 'playwright-report',
      },
    ],
  ],
  use: {
    baseURL:
      mode === 'staging' || mode === 'focus'
        ? stagingBase || localBase
        : mode === 'demo'
          ? demoBase
          : localBase,
    ignoreHTTPSErrors: remoteDemo || mode === 'staging' || mode === 'focus',
    trace: isDemo ? 'off' : 'retain-on-failure',
    screenshot: isDemo ? 'on' : 'only-on-failure',
    video: isDemo ? 'on' : 'retain-on-failure',
    actionTimeout: 20_000,
    navigationTimeout: 30_000,
  },
  webServer,
  projects,
})
