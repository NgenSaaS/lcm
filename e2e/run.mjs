/**
 * Cross-platform Playwright runner that sets E2E_MODE before loading config.
 * Usage: node e2e/run.mjs [mode] [...playwright args]
 */
import { spawnSync } from 'node:child_process'
import process from 'node:process'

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

/** @type {Record<string, string>} */
const REPORT_GREPS = Object.fromEntries(
  REPORT_SUITE_NAMES.map((n) => [n, `@${n}-actions`]),
)

const mode = process.argv[2] || 'local'
const extra = process.argv.slice(3)

const allowed = new Set(['local', 'api', 'demo', 'staging', 'focus', ...REPORT_SUITE_NAMES])
if (!allowed.has(mode)) {
  console.error(
    `Unknown E2E_MODE "${mode}". Use local | api | demo | staging | focus | ${REPORT_SUITE_NAMES.join(' | ')}.`,
  )
  process.exit(1)
}

process.env.E2E_MODE = mode
if (mode === 'focus') {
  process.env.E2E_FOCUS = '1'
  const hasGrep = extra.some((a) => a === '--grep' || a.startsWith('--grep='))
  if (!hasGrep) {
    extra.unshift('--grep', '@focus')
  }
}
if (REPORT_GREPS[mode]) {
  process.env.E2E_REPORTS_DIR = process.env.E2E_REPORTS_DIR || 'D:/E2E-Reports'
  const hasGrep = extra.some((a) => a === '--grep' || a.startsWith('--grep='))
  if (!hasGrep) {
    extra.unshift('--grep', REPORT_GREPS[mode])
  }
}

const result = spawnSync('npx', ['playwright', 'test', ...extra], {
  stdio: 'inherit',
  env: process.env,
  shell: true,
})
process.exit(result.status ?? 1)
