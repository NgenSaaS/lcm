/**
 * Run @focus suite against staging/alpha, then archive HTML report.
 * Env: E2E_BASE_URL, E2E_TENANT_SLUG (recommended).
 */
import { spawnSync } from 'node:child_process'
import process from 'node:process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '../..')

if (!String(process.env.E2E_BASE_URL || '').trim()) {
  console.error('Set E2E_BASE_URL (e.g. https://alpha.exphosted.com:8443)')
  process.exit(1)
}

const run = spawnSync('node', [path.join(root, 'e2e/run.mjs'), 'focus'], {
  stdio: 'inherit',
  env: process.env,
  shell: true,
  cwd: root,
})

const archive = spawnSync(
  'node',
  [path.join(root, 'e2e/scripts/archive-focus-report.mjs')],
  { stdio: 'inherit', env: process.env, shell: true, cwd: root },
)

process.exit(run.status ?? archive.status ?? 1)
