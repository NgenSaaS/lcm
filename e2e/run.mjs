/**
 * Cross-platform Playwright runner that sets E2E_MODE before loading config.
 * Usage: node e2e/run.mjs [local|api|demo|staging] [...playwright args]
 */
import { spawnSync } from 'node:child_process'
import process from 'node:process'

const mode = process.argv[2] || 'local'
const extra = process.argv.slice(3)
const allowed = new Set(['local', 'api', 'demo', 'staging'])
if (!allowed.has(mode)) {
  console.error(`Unknown E2E_MODE "${mode}". Use local | api | demo | staging.`)
  process.exit(1)
}

process.env.E2E_MODE = mode
const result = spawnSync('npx', ['playwright', 'test', ...extra], {
  stdio: 'inherit',
  env: process.env,
  shell: true,
})
process.exit(result.status ?? 1)
