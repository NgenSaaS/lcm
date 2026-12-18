// UI contrast audit: signs in, visits every staff screen (plus the view pop-ups and the sign-in
// page) in each theme/mode, and records every visible text whose contrast against the
// background actually painted behind it is below WCAG AA (4.5:1, or 3:1 for large text).
//
//   AUDIT_EMAIL=… AUDIT_PASSWORD=… THEMES=harbour:dark,harbour:light \
//     PLAYWRIGHT_BROWSERS_PATH=… node scripts/ui-contrast-audit.mjs
//   python3 scripts/ui-contrast-report.py contrast-audit.json
//
// Needs the app running (default http://127.0.0.1:5173, AUDIT_BASE to change) with the API.
// Known blind spot: a background painted by a sibling layer (e.g. the sign-in photo panel).
import { chromium } from '@playwright/test'
import fs from 'node:fs'
const BASE = process.env.AUDIT_BASE || 'http://127.0.0.1:5173'
const EMAIL = process.env.AUDIT_EMAIL
const PASSWORD = process.env.AUDIT_PASSWORD
if (!EMAIL || !PASSWORD) {
  console.error('Set AUDIT_EMAIL and AUDIT_PASSWORD (a local or staging super admin).')
  process.exit(2)
}
const THEMES = (process.env.THEMES || 'harbour:dark,harbour:light').split(',').map((t) => t.split(':'))
const OUT = process.env.OUT || 'contrast-audit.json'

const scan = () => {
  const parse = (c) => {
    const m = c && c.match(/rgba?\(([^)]+)\)/)
    if (!m) {
      const o = c && c.match(/oklch|color\(/) ; return null
    }
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number)
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }
  }
  const cache = (window.__rgbCache ||= new Map())
  const cv = (window.__cv ||= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }))
  const x = (window.__cx ||= cv.getContext('2d', { willReadFrequently: true }))
  const toRgb = (c) => {
    if (!c) return null
    if (cache.has(c)) return cache.get(c)
    if (c === 'transparent' || c === 'rgba(0, 0, 0, 0)') { cache.set(c, { r: 0, g: 0, b: 0, a: 0 }); return cache.get(c) }
    x.clearRect(0, 0, 1, 1); x.fillStyle = '#000'; x.fillStyle = c; x.fillRect(0, 0, 1, 1)
    const d = x.getImageData(0, 0, 1, 1).data
    const v = { r: d[0], g: d[1], b: d[2], a: d[3] / 255 }
    cache.set(c, v); return v
  }
  const lum = ({ r, g, b }) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
  }
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
  const blend = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 })
  const bgOf = (el) => {
    const stack = []
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const cs = getComputedStyle(n)
      const img = cs.backgroundImage
      const sz = cs.backgroundSize || 'auto'
      const thin = /(^|\s)([0-9.]+)px/.test(sz) && sz.split(/\s+/).some((v) => v.endsWith('px') && parseFloat(v) < 12)
      if (img && img.includes('gradient') && !thin) {
        const m = img.match(/(rgba?\([^)]+\)|oklch\([^)]+\)|color\([^)]+\)|#[0-9a-f]{3,8})/i)
        if (m) { const c = toRgb(m[1]); if (c && c.a > 0.5) { stack.push(c); break } }
      }
      const c = toRgb(cs.backgroundColor)
      if (c && c.a > 0) { stack.push(c); if (c.a >= 0.99) break }
    }
    let base = { r: 255, g: 255, b: 255, a: 1 }
    const bodyBg = toRgb(getComputedStyle(document.body).backgroundColor); if (bodyBg && bodyBg.a > 0) base = bodyBg
    for (let i = stack.length - 1; i >= 0; i--) base = stack[i].a >= 0.99 ? stack[i] : blend(stack[i], base)
    return base
  }
  const out = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const seen = new Set()
  while (walker.nextNode()) {
    const t = walker.currentNode
    if (!t.textContent.trim()) continue
    const el = t.parentElement
    if (!el || seen.has(el)) continue
    seen.add(el)
    if (el.closest('svg,script,style,noscript,[aria-hidden="true"],.sr-only,[disabled],option')) continue
    const r = el.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) continue
    const cs = getComputedStyle(el)
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.35) continue
    let hidden = false
    for (let n = el; n; n = n.parentElement) { const s = getComputedStyle(n); if (Number(s.opacity) < 0.35 || s.visibility === 'hidden') { hidden = true; break } }
    if (hidden) continue
    const fg0 = toRgb(cs.color); if (!fg0) continue
    const bg = bgOf(el)
    const fg = fg0.a < 1 ? blend(fg0, bg) : fg0
    const rt = ratio(fg, bg)
    const size = parseFloat(cs.fontSize); const bold = Number(cs.fontWeight) >= 600
    const large = size >= 24 || (size >= 18.66 && bold)
    const need = large ? 3 : 4.5
    if (rt < need) {
      const path = []; for (let n = el, i = 0; n && n !== document.body && i < 4; n = n.parentElement, i++) path.push((n.tagName.toLowerCase()) + (n.className && typeof n.className === 'string' ? '.' + n.className.trim().split(/\s+/).slice(0, 6).join('.') : ''))
      out.push({ text: t.textContent.trim().slice(0, 50), ratio: +rt.toFixed(2), need, fg: `rgb(${fg.r},${fg.g},${fg.b})`, bg: `rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)})`, cls: (el.className && typeof el.className === 'string') ? el.className : '', path: path.join(' < ') })
    }
  }
  return out
}

const b = await chromium.launch()
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } })
await ctx.addInitScript(() => localStorage.setItem('logistics-crm-app-tour-completed', '1'))
const p = await ctx.newPage()
await p.goto(BASE + '/login')
await p.getByLabel('Email address').fill(EMAIL)
await p.getByLabel(/^Password/i).fill(PASSWORD)
await p.getByRole('button', { name: 'Sign in' }).click()
await p.waitForURL(/dashboard/, { timeout: 40000 })
const ids = await p.evaluate(async () => {
  const g = async (u) => { try { const r = await fetch(u, { credentials: 'include', headers: { 'X-Tenant-Slug': 'alpha' } }); const d = await r.json(); const a = Array.isArray(d) ? d : d.items || d.data || []; return a[0]?.id } catch { return null } }
  return { enq: await g('/api/enquiries?limit=1'), quo: await g('/api/quotations?limit=1'), inv: await g('/api/invoices?limit=1'), cli: await g('/api/clients?limit=1') }
})
const routes = (process.env.ROUTES ? process.env.ROUTES.split(',') : null) || ['/dashboard', '/enquiries', ids.enq && `/enquiries/${ids.enq}`, ids.enq && `/enquiries/${ids.enq}/pricing`, '/enquiries/new', '/quotations', ids.quo && `/quotations/${ids.quo}`, '/quotations/new', '/invoices', ids.inv && `/invoices/${ids.inv}`, '/clients', ids.cli && `/clients/${ids.cli}`, '/clients/new', '/users', '/users/new', '/settings', '/accounting/settings', '/automation/inbox', '/automation/channels', '/automation/policies', '/ingest', '/customs', '/customs/settings', '/compliance', '/reports', '/targets', '/shipments', '/email-templates', '/audit-logs', '/security', '/help', '/import/upload', '/import/jobs', '/recently-deleted'].filter(Boolean)
if (process.env.ROUTES) for (let i = 0; i < routes.length; i++) routes[i] = routes[i].replace('{enq}', ids.enq).replace('{quo}', ids.quo).replace('{inv}', ids.inv).replace('{cli}', ids.cli)
// extra: modal views
const modals = [['/quotations', 'button[title^="View"], button[aria-label^="View"]'], ['/invoices', 'button[title^="View"], button[aria-label^="View"]'], ['/enquiries', 'button[title^="View"], button[aria-label^="View"]']]
const results = []
for (const [theme, mode] of THEMES) {
  await p.evaluate(([t, m]) => {
    const k = 'logistics-crm-storage'; const raw = JSON.parse(localStorage.getItem(k) || '{}'); const st = raw.state || raw
    Object.assign(st, { themeId: t, chromeTheme: t, colorMode: m, uiTheme: m, appearanceUserSet: true })
    localStorage.setItem(k, JSON.stringify(raw.state ? raw : st))
  }, [theme, mode])
  for (const r of routes) {
    try { await p.goto(BASE + r); } catch { await p.waitForTimeout(3000); await p.goto(BASE + r).catch(() => {}) }
    await p.waitForTimeout(2200)
    const got = await p.evaluate(scan).catch(() => [])
    const realTheme = await p.evaluate(() => document.documentElement.dataset.theme + '/' + document.documentElement.dataset.mode)
    for (const g of got) results.push({ theme: realTheme, route: r, ...g })
  }
  for (const [r, sel] of modals) {
    try { await p.goto(BASE + r) } catch { await p.waitForTimeout(4000); await p.goto(BASE + r).catch(() => {}) }
    await p.waitForTimeout(2200)
    const btn = p.locator(sel).first()
    if (await btn.count()) { await btn.click().catch(() => {}); await p.waitForTimeout(1500)
      const got = await p.evaluate(scan)
      const realTheme = await p.evaluate(() => document.documentElement.dataset.theme + '/' + document.documentElement.dataset.mode)
      for (const g of got) results.push({ theme: realTheme, route: r + ' (view modal)', ...g })
      if (process.env.SHOT) { fs.mkdirSync('./contrast-shots', { recursive: true }); await p.screenshot({ path: `./contrast-shots/${theme}-${mode}${r.replace(/\//g, '_')}-modal.png` }) }
    }
  }
}
// Signed-out sign-in page per theme
for (const [theme, mode] of THEMES) {
  const c2 = await b.newContext({ viewport: { width: 1440, height: 900 } })
  const q = await c2.newPage()
  await q.goto(BASE + '/login'); await q.evaluate(([t, m]) => { localStorage.setItem('logistics-crm-storage', JSON.stringify({ state: { themeId: t, chromeTheme: t, colorMode: m, uiTheme: m, appearanceUserSet: true }, version: 17 })) }, [theme, mode])
  await q.reload(); await q.waitForTimeout(2000)
  const got = await q.evaluate(scan)
  const realTheme = await q.evaluate(() => document.documentElement.dataset.theme + '/' + document.documentElement.dataset.mode)
  for (const g of got) results.push({ theme: realTheme, route: '/login', ...g })
  if (process.env.SHOT) { fs.mkdirSync('./contrast-shots', { recursive: true }); await q.screenshot({ path: `./contrast-shots/login-${theme}-${mode}.png` }) }
  await c2.close()
}
fs.writeFileSync(OUT, JSON.stringify(results, null, 1))
console.log('ids', JSON.stringify(ids), 'findings', results.length)
await b.close()
