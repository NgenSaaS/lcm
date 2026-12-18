// @ts-check
import { defineConfig, devices } from '@playwright/test'
import fs from 'node:fs'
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

/** @param {string} name */
function videoSuite(name) {
  return {
    dir: name,
    testDir: `e2e/specs/${name}`,
    grep: new RegExp(`@${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-actions`),
    project: `${name}-actions`,
  }
}

/** Video suites → D:/E2E-Reports/{suite} (override with E2E_REPORTS_DIR). */
const REPORT_SUITE_NAMES = [
  'portal',
  'clients',
  'enquiries',
  'quotations',
  'invoices',
  'shipments',
  'users',
  'email-templates',
  'customs',
  'reports',
  'dashboard',
  'help',
  'compliance',
  'accounting',
  'bulk-import',
  'ingest',
  'lead-capture',
  'security',
  'audit-logs',
  'settings',
  'platform',
]

/** @type {Record<string, ReturnType<typeof videoSuite>>} */
const REPORT_SUITES = Object.fromEntries(REPORT_SUITE_NAMES.map((n) => [n, videoSuite(n)]))

const reportsRoot = process.env.E2E_REPORTS_DIR || 'D:/E2E-Reports'
const reportSuite = REPORT_SUITES[mode] || null
const suiteReportsDir = reportSuite ? path.join(reportsRoot, reportSuite.dir) : null
if (suiteReportsDir) {
  fs.mkdirSync(path.join(suiteReportsDir, 'test-results'), { recursive: true })
  fs.mkdirSync(path.join(suiteReportsDir, 'html'), { recursive: true })
}

const ACTIONS_TAG_INVERT = new RegExp(
  REPORT_SUITE_NAMES.map((n) => `@${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-actions`).join('|'),
)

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

const demoViewport = {
  ...devices['Desktop Chrome'],
  viewport: { width: 1920, height: 1080 },
  deviceScaleFactor: 1,
  launchOptions: {
    ...(devices['Desktop Chrome'].launchOptions || {}),
    slowMo: Number(process.env.E2E_DEMO_SLOWMO || 900),
  },
}

const videoProjectUse = {
  ...devices['Desktop Chrome'],
  viewport: { width: 1920, height: 1080 },
  deviceScaleFactor: 1,
  baseURL: stagingBase,
  ignoreHTTPSErrors: true,
  video: 'on',
  screenshot: 'on',
  trace: 'retain-on-failure',
  actionTimeout: 30_000,
  navigationTimeout: 45_000,
}

/** @type {import('@playwright/test').Project[]} */
const projects = []
if (mode === 'local') {
  projects.push({
    name: 'local-crm',
    testDir: path.join(__dirname, 'e2e/specs'),
    grepInvert: new RegExp(`@api|@staging|@demo|${ACTIONS_TAG_INVERT.source}`),
    use: { ...devices['Desktop Chrome'], baseURL: localBase },
  })
} else if (mode === 'api') {
  projects.push({
    name: 'api-local',
    testDir: path.join(__dirname, 'e2e/specs'),
    grep: /@api/,
    grepInvert: new RegExp(`@demo|${ACTIONS_TAG_INVERT.source}`),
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
} else if (reportSuite) {
  if (!stagingBase) {
    throw new Error(
      `E2E_MODE=${mode} requires E2E_BASE_URL (e.g. https://alpha.exphosted.com:8443)`,
    )
  }
  projects.push({
    name: reportSuite.project,
    testDir: path.join(__dirname, reportSuite.testDir),
    grep: reportSuite.grep,
    timeout: 180_000,
    use: videoProjectUse,
  })
} else {
  throw new Error(
    `Unknown E2E_MODE="${mode}". Use local | api | demo | staging | focus | ${REPORT_SUITE_NAMES.join(' | ')}.`,
  )
}

const isDemo = mode === 'demo'
const isFocus = mode === 'focus'
const usesReportsDir = Boolean(suiteReportsDir)
const liveBaseModes = new Set(['staging', 'focus', ...REPORT_SUITE_NAMES])

export default defineConfig({
  testDir: './e2e/specs',
  fullyParallel: mode === 'local',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: isDemo || usesReportsDir || mode !== 'local' ? 1 : process.env.CI ? 2 : 2,
  timeout: isDemo ? 600_000 : usesReportsDir ? 180_000 : isFocus ? 120_000 : 90_000,
  globalSetup: path.join(__dirname, 'e2e/global-setup.js'),
  outputDir: suiteReportsDir
    ? path.join(suiteReportsDir, 'test-results')
    : path.join(__dirname, 'test-results'),
  reporter: [
    ['list'],
    [
      'html',
      {
        open: process.env.CI || isDemo || isFocus || usesReportsDir ? 'never' : 'on-failure',
        outputFolder: suiteReportsDir
          ? path.join(suiteReportsDir, 'html')
          : 'playwright-report',
      },
    ],
  ],
  use: {
    baseURL: liveBaseModes.has(mode)
      ? stagingBase || localBase
      : mode === 'demo'
        ? demoBase
        : localBase,
    ignoreHTTPSErrors: remoteDemo || liveBaseModes.has(mode),
    trace: isDemo ? 'off' : 'retain-on-failure',
    screenshot: isDemo || usesReportsDir ? 'on' : 'only-on-failure',
    video: isDemo || usesReportsDir ? 'on' : 'retain-on-failure',
    actionTimeout: 20_000,
    navigationTimeout: 30_000,
  },
  webServer,
  projects,
})
