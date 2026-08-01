/**
 * Cross-platform Playwright runner that sets E2E_MODE before loading config.
 * Usage: node e2e/run.mjs [local|api|demo|staging|focus] [...playwright args]
 *
 * focus → E2E_MODE=focus (requires E2E_BASE_URL); greps @focus unless caller passes --grep.
 */
import { spawnSync } from 'node:child_process'
import process from 'node:process'

const mode = process.argv[2] || 'local'
const extra = process.argv.slice(3)
const allowed = new Set(['local', 'api', 'demo', 'staging', 'focus'])
if (!allowed.has(mode)) {
  console.error(`Unknown E2E_MODE "${mode}". Use local | api | demo | staging | focus.`)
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

const result = spawnSync('npx', ['playwright', 'test', ...extra], {
  stdio: 'inherit',
  env: process.env,
  shell: true,
})
process.exit(result.status ?? 1)
