/**
 * Generate REPORT.md + overall-summary.html from k6 *-summary.json files.
 * Usage: node generate-report.mjs --dir D:/E2E-Reports/loadtest/<stamp> [--stamp ...]
 */
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'

function arg(name, fallback = '') {
  const i = process.argv.indexOf(name)
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1]
  return fallback
}

const outDir = path.resolve(arg('--dir', process.env.LOADTEST_OUT_DIR || '.'))
const stamp = arg('--stamp', process.env.LOADTEST_STAMP || path.basename(outDir))
const tenants = process.env.TENANTS || 'alpha,bravo,charlie'
const baseUrl = process.env.BASE_URL || 'https://alpha.exphosted.com:8443'
const rootDomain = process.env.ROOT_DOMAIN || 'exphosted.com'

if (!fs.existsSync(outDir)) {
  console.error(`Directory not found: ${outDir}`)
  process.exit(1)
}

/** @param {string} file */
function readSummary(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function metric(summary, name, agg = 'p(95)') {
  const m = summary?.metrics?.[name]
  if (!m) return null
  const vals = m.values || m
  if (agg === 'rate') {
    if (typeof vals.rate === 'number') return vals.rate
    // k6 Rate metrics often expose failure ratio as `value` (0–1)
    if (typeof vals.value === 'number') return vals.value
  }
  if (agg === 'count' && typeof vals.count === 'number') return vals.count
  if (agg === 'value' && typeof vals.value === 'number') return vals.value
  if (agg in vals && typeof vals[agg] === 'number') return vals[agg]
  if (agg === 'max' && typeof vals.max === 'number') return vals.max
  return null
}

/** Aggregate check pass rate from root_group.checks when metrics.checks missing. */
function checksRate(summary) {
  const fromMetric = metric(summary, 'checks', 'rate')
  if (fromMetric != null) return fromMetric
  const checks = summary?.root_group?.checks
  if (!checks || typeof checks !== 'object') return null
  let passes = 0
  let fails = 0
  for (const c of Object.values(checks)) {
    passes += c.passes || 0
    fails += c.fails || 0
  }
  const total = passes + fails
  return total ? passes / total : null
}

/** true = all thresholds OK; false = at least one breached; null = unknown */
function thresholdsPass(summary) {
  const metrics = summary?.metrics || {}
  let saw = false
  let ok = true
  for (const m of Object.values(metrics)) {
    const th = m?.thresholds
    if (!th || typeof th !== 'object') continue
    for (const breached of Object.values(th)) {
      saw = true
      // k6: true => threshold breached (fail), false => ok
      if (breached === true) ok = false
    }
  }
  if (summary?.thresholds && typeof summary.thresholds === 'object') {
    for (const t of Object.values(summary.thresholds)) {
      saw = true
      if (t && t.ok === false) ok = false
      if (t === true) ok = false
    }
  }
  return saw ? ok : null
}

function fmtMs(v) {
  if (v == null || Number.isNaN(v)) return '—'
  return `${Math.round(v)} ms`
}

function fmtPct(v) {
  if (v == null || Number.isNaN(v)) return '—'
  return `${(v * 100).toFixed(2)}%`
}

function fmtNum(v) {
  if (v == null || Number.isNaN(v)) return '—'
  return String(Math.round(v * 1000) / 1000)
}

const files = fs
  .readdirSync(outDir)
  .filter((f) => f.endsWith('-summary.json'))
  .sort()

/** @type {{ name: string, summary: any, pass: boolean|null, errorRate: number|null, p95: number|null, checks: number|null, iters: number|null, vusMax: number|null }[]} */
const profiles = []

for (const f of files) {
  const name = f.replace(/-summary\.json$/, '')
  const summary = readSummary(path.join(outDir, f))
  if (!summary) continue
  // Never leak JWTs from setup_data into derived reports
  if (summary.setup_data) delete summary.setup_data

  const errorRate = metric(summary, 'http_req_failed', 'rate')
  const p95 = metric(summary, 'http_req_duration', 'p(95)')
  const checks = checksRate(summary)
  const iters = metric(summary, 'iterations', 'count')
  const vusMax =
    metric(summary, 'vus_max', 'value') ??
    metric(summary, 'vus_max', 'max') ??
    metric(summary, 'vus_max', 'p(95)')
  let pass = thresholdsPass(summary)
  if (pass == null && errorRate != null) {
    // Soft infer for scripts without thresholds in export
    pass = errorRate < 0.05 && (checks == null || checks > 0.9)
  }
  // login_429: high http_req_failed is expected (wrong password / 429)
  if (name.includes('login_429') && checks != null) {
    pass = checks > 0.5
  }
  profiles.push({ name, summary, pass, errorRate, p95, checks, iters, vusMax })
}

const passed = profiles.filter((p) => p.pass === true).length
const failed = profiles.filter((p) => p.pass === false).length
const unknown = profiles.length - passed - failed

const generatedAt = new Date().toISOString()

const md = `# Load test campaign report

| Field | Value |
|-------|-------|
| Date (UTC) | ${generatedAt} |
| Stamp | \`${stamp}\` |
| Base URL | \`${baseUrl}\` |
| Tenants | \`${tenants}\` |
| Root domain | \`${rootDomain}\` |
| Profiles | ${profiles.length} |
| Pass / Fail / Unknown | **${passed}** / **${failed}** / ${unknown} |
| Artifacts | \`${outDir}\` |

## Environment posture

| Check | Notes |
|-------|-------|
| \`/api/health/ready\` | Gate run at campaign start (see logs) |
| Multi-tenant Host | \`https://{slug}.${rootDomain}:8443\` |
| Auth | Bearer via \`POST /api/auth/login\` (CSRF skipped) |
| Personas | Staff (\`sales@\`) + Portal (\`portal@\`) per tenant |
| Rate limits | Capacity profiles assume limits raised/disabled; \`login_429\` validates limiter when ON |

## Results by profile

| Profile | Error rate | http p95 | Checks | Max VUs | Iterations | Pass? |
|---------|------------|----------|--------|---------|------------|-------|
${profiles
  .map(
    (p) =>
      `| ${p.name} | ${fmtPct(p.errorRate)} | ${fmtMs(p.p95)} | ${fmtPct(p.checks)} | ${fmtNum(p.vusMax)} | ${fmtNum(p.iters)} | ${p.pass === true ? 'PASS' : p.pass === false ? 'FAIL' : '—'} |`,
  )
  .join('\n')}

### SLO reference

- Smoke multi: error &lt; 1%, p95 &lt; 800 ms
- Average multi: error &lt; 1%, p95 &lt; 1.2 s
- Peak multi: error &lt; 2%, p95 &lt; 2.0 s
- Soak: error &lt; 1%, p95 drift &lt; 20% (compare early vs late windows in logs)
- Spike: error &lt; 5% soft (429 expected if rate limits ON)

## Multi-tenant isolation

Concurrent staff + portal VUs hit **alpha / bravo / charlie** Hosts in parallel. Metrics are tagged \`tenant\` + \`persona\` in k6 (see per-profile logs). JWT tenant claims must match Host; cross-tenant leakage would surface as 401/403 spikes.

## Observations

- Bottleneck candidates: crm-api CPU, portal-api, PgBouncer client count, Redis, rate-limit 429s from shared generator IP.
- Review \`*-summary.json\` and \`*.log\` in this folder for tagged breakdowns.
- \`login_429\` should show eventual HTTP 429 when rate limits are enabled.

## Follow-ups

| Action | Owner | Due |
|--------|-------|-----|
| Tune \`DB_POOL_SIZE\` / PgBouncer if p95 regresses under peak | | |
| Confirm \`RATE_LIMIT_*\` posture for capacity vs abuse tests | | |
| Re-run \`all-multi\` soak (30m–2h) after baseline | | |

## Artifacts

- HTML summary: [overall-summary.html](./overall-summary.html)
- Per-profile: \`*-summary.json\`, \`*.log\`
`

fs.writeFileSync(path.join(outDir, 'REPORT.md'), md, 'utf8')

const rows = profiles
  .map((p) => {
    const cls = p.pass === true ? 'pass' : p.pass === false ? 'fail' : 'unk'
    const label = p.pass === true ? 'PASS' : p.pass === false ? 'FAIL' : '—'
    return `<tr>
      <td><strong>${escapeHtml(p.name)}</strong></td>
      <td><span class="badge ${cls}">${label}</span></td>
      <td>${fmtPct(p.errorRate)}</td>
      <td>${fmtMs(p.p95)}</td>
      <td>${fmtPct(p.checks)}</td>
      <td>${fmtNum(p.vusMax)}</td>
      <td>${fmtNum(p.iters)}</td>
      <td><a href="./${encodeURIComponent(p.name)}-summary.json">JSON</a> · <a href="./${encodeURIComponent(p.name)}.log">log</a></td>
    </tr>`
  })
  .join('\n')

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Load test — Overall summary (${escapeHtml(stamp)})</title>
<style>
  :root {
    --bg: #0f172a; --panel: #1e293b; --panel2: #334155; --text: #f1f5f9;
    --muted: #94a3b8; --ok: #22c55e; --fail: #ef4444; --accent: #38bdf8; --border: #475569;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; font-family: "Segoe UI", system-ui, sans-serif;
    background: linear-gradient(160deg, #0f172a, #1e293b 55%, #0f172a);
    color: var(--text); min-height: 100vh; line-height: 1.5;
  }
  .wrap { max-width: 1100px; margin: 0 auto; padding: 2rem 1.25rem 3rem; }
  h1 { margin: 0 0 .35rem; font-size: 1.65rem; }
  h1 span { color: var(--accent); }
  .meta { color: var(--muted); font-size: .95rem; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: .75rem; margin: 1.5rem 0; }
  .kpi { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: 1rem; }
  .kpi .n { font-size: 1.6rem; font-weight: 700; }
  .kpi .l { color: var(--muted); font-size: .75rem; text-transform: uppercase; letter-spacing: .04em; }
  .kpi.ok .n { color: var(--ok); }
  .kpi.fail .n { color: var(--fail); }
  h2 { font-size: 1.1rem; border-left: 3px solid var(--accent); padding-left: .65rem; margin: 1.75rem 0 .75rem; }
  table { width: 100%; border-collapse: collapse; background: var(--panel); border: 1px solid var(--border); border-radius: 10px; overflow: hidden; font-size: .88rem; }
  th, td { text-align: left; padding: .65rem .8rem; border-bottom: 1px solid var(--border); vertical-align: top; }
  th { background: var(--panel2); color: var(--muted); font-size: .7rem; text-transform: uppercase; letter-spacing: .04em; }
  tr:last-child td { border-bottom: none; }
  .badge { display: inline-block; padding: .12rem .5rem; border-radius: 999px; font-size: .72rem; font-weight: 700; }
  .badge.pass { background: rgba(34,197,94,.15); color: var(--ok); }
  .badge.fail { background: rgba(239,68,68,.15); color: var(--fail); }
  .badge.unk { background: rgba(148,163,184,.15); color: #cbd5e1; }
  a { color: var(--accent); text-decoration: none; }
  a:hover { text-decoration: underline; }
  .card { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: 1rem 1.2rem; color: var(--muted); }
  footer { margin-top: 2rem; color: var(--muted); font-size: .85rem; border-top: 1px solid var(--border); padding-top: 1rem; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>Load test — <span>Overall summary</span></h1>
    <p class="meta">
      Stamp <strong>${escapeHtml(stamp)}</strong> · Generated ${escapeHtml(generatedAt)}<br />
      Target <strong>${escapeHtml(baseUrl)}</strong> · Tenants <strong>${escapeHtml(tenants)}</strong><br />
      Host pattern <code>https://{slug}.${escapeHtml(rootDomain)}:8443</code> · Staff + portal concurrent
    </p>
  </header>

  <div class="kpis">
    <div class="kpi"><div class="n">${profiles.length}</div><div class="l">Profiles</div></div>
    <div class="kpi ok"><div class="n">${passed}</div><div class="l">Passed</div></div>
    <div class="kpi fail"><div class="n">${failed}</div><div class="l">Failed</div></div>
    <div class="kpi"><div class="n">${escapeHtml(tenants.split(',').length)}</div><div class="l">Tenants</div></div>
  </div>

  <h2>Results by profile</h2>
  <table>
    <thead>
      <tr>
        <th>Profile</th><th>Status</th><th>Error rate</th><th>p95</th><th>Checks</th><th>Max VUs</th><th>Iterations</th><th>Artifacts</th>
      </tr>
    </thead>
    <tbody>
      ${rows || '<tr><td colspan="8">No *-summary.json found — run the campaign first.</td></tr>'}
    </tbody>
  </table>

  <h2>SLO legend</h2>
  <div class="card">
    <ul>
      <li><strong>Smoke multi</strong> — error &lt; 1%, p95 &lt; 800 ms (gate)</li>
      <li><strong>Average multi</strong> — error &lt; 1%, p95 &lt; 1.2 s</li>
      <li><strong>Peak multi</strong> — error &lt; 2%, p95 &lt; 2.0 s</li>
      <li><strong>Spike</strong> — soft error &lt; 5%; 429 expected if rate limits ON</li>
      <li><strong>Portal burst</strong> — real <code>portal@</code> JWT against KPI + lists</li>
      <li><strong>login_429</strong> — abuse protection must eventually 429 when limits enabled</li>
    </ul>
  </div>

  <h2>Detailed report</h2>
  <div class="card">
    See <a href="./REPORT.md">REPORT.md</a> for posture, isolation notes, and follow-ups.
  </div>

  <footer>
    k6 multi-tenant campaign · Logistics CRM · Artifacts under this folder
  </footer>
</div>
</body>
</html>
`

fs.writeFileSync(path.join(outDir, 'overall-summary.html'), html, 'utf8')
console.log(`Wrote ${path.join(outDir, 'REPORT.md')}`)
console.log(`Wrote ${path.join(outDir, 'overall-summary.html')}`)
