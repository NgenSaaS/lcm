/**
 * Archive Playwright HTML report for focus-group facilitators.
 * Copies playwright-report/ → artifacts/focus-group-e2e/ and writes a short summary.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '../..')
const src = path.join(root, 'playwright-report')
const dest = path.join(root, 'artifacts', 'focus-group-e2e')

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true })
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const s = path.join(from, entry.name)
    const d = path.join(to, entry.name)
    if (entry.isDirectory()) copyDir(s, d)
    else fs.copyFileSync(s, d)
  }
}

if (!fs.existsSync(src)) {
  console.error(`Missing ${src} — run the focus suite first.`)
  process.exit(1)
}

fs.rmSync(dest, { recursive: true, force: true })
copyDir(src, dest)

const resultsJson = path.join(root, 'test-results', '.last-run.json')
let summaryLine = 'See index.html for full Playwright report.'
if (fs.existsSync(resultsJson)) {
  try {
    const raw = JSON.parse(fs.readFileSync(resultsJson, 'utf8'))
    summaryLine = `Last run status: ${raw.status || 'unknown'}`
  } catch {
    /* ignore */
  }
}

const readme = `# Focus-group E2E report

Generated: ${new Date().toISOString()}

${summaryLine}

Open \`index.html\` in a browser (or \`npx playwright show-report artifacts/focus-group-e2e\`).

Target host is typically \`https://alpha.exphosted.com:8443\` with \`E2E_TENANT_SLUG=alpha\`.
`
fs.writeFileSync(path.join(dest, 'README.md'), readme)
console.log(`Archived HTML report → ${dest}`)
