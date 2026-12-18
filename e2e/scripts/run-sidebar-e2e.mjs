/**
 * Run all remaining sidebar module E2E suites (video → D:/E2E-Reports).
 * Skips already-completed core CRM: portal, clients, enquiries, quotations, invoices, shipments
 * unless E2E_SIDEBAR_INCLUDE_CORE=1.
 */
import { spawnSync } from 'node:child_process'
import process from 'node:process'

const core = new Set([
  'portal',
  'clients',
  'enquiries',
  'quotations',
  'invoices',
  'shipments',
])

const remaining = [
  'dashboard',
  'reports',
  'customs',
  'compliance',
  'users',
  'email-templates',
  'accounting',
  'bulk-import',
  'ingest',
  'help',
  'security',
  'audit-logs',
  'settings',
  'platform',
]

const includeCore = process.env.E2E_SIDEBAR_INCLUDE_CORE === '1'
const modes = includeCore
  ? [...core, ...remaining]
  : remaining

process.env.E2E_REPORTS_DIR = process.env.E2E_REPORTS_DIR || 'D:/E2E-Reports'
if (!process.env.E2E_BASE_URL) {
  console.error('Set E2E_BASE_URL (e.g. https://alpha.exphosted.com:8443)')
  process.exit(1)
}

let failed = 0
for (const mode of modes) {
  console.log(`\n======== E2E ${mode} → ${process.env.E2E_REPORTS_DIR}/${mode} ========\n`)
  const r = spawnSync('node', ['e2e/run.mjs', mode], {
    stdio: 'inherit',
    env: process.env,
    shell: true,
  })
  if ((r.status ?? 1) !== 0) {
    failed += 1
    console.error(`Suite failed: ${mode}`)
  }
}

console.log(`\nDone. Failed suites: ${failed}/${modes.length}`)
process.exit(failed ? 1 : 0)
