// @ts-check
/**
 * Presentation layer for recorded product demos (Playwright video).
 *
 * Adds what a viewer needs and a plain test run lacks: a visible cursor that glides to each
 * target, a highlight ring before every click, chapter title cards, a caption bar that explains
 * each step, and a mock phone / mail-client card that shows an inbound message as it arrives.
 * Overlays are pointer-events:none so they never intercept the test's own clicks.
 *
 * Pace: E2E_DEMO_PACE multiplies every pause (1 = presentation speed, 0.5 = brisk, 0 = no
 * pauses for CI). Cursor gliding and typing delays scale with it too.
 */

const PACE = Math.max(0, Number(process.env.E2E_DEMO_PACE ?? 1))

/** @param {number} ms */
export const paced = (ms) => Math.round(ms * PACE)

/** @param {import('@playwright/test').Page} page @param {number} ms */
export async function hold(page, ms) {
  const t = paced(ms)
  if (t > 0) await page.waitForTimeout(t)
}

const OVERLAY_CSS = `
#demo-cursor{position:fixed;left:0;top:0;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%!important;
  background:rgba(255,196,0,.45);border:2px solid rgba(214,120,0,.95);box-shadow:0 0 0 4px rgba(255,196,0,.18);
  z-index:2147483647;pointer-events:none;transition:transform .12s ease;}
#demo-cursor.down{transform:scale(.7);background:rgba(255,140,0,.7)}
.demo-ripple{position:fixed;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%!important;border:3px solid rgba(214,120,0,.9);
  z-index:2147483646;pointer-events:none;animation:demo-ripple .6s ease-out forwards}
@keyframes demo-ripple{to{transform:scale(4);opacity:0}}
#demo-ring{position:fixed;z-index:2147483645;pointer-events:none;border:3px solid #f59e0b;border-radius:8px!important;
  box-shadow:0 0 0 6px rgba(245,158,11,.22),0 0 24px rgba(245,158,11,.45);transition:all .25s ease}
#demo-ring-label{position:absolute;left:-3px;top:-34px;white-space:nowrap;background:#f59e0b;color:#111;
  font:600 15px/1.2 system-ui,sans-serif;padding:5px 10px;border-radius:6px}
#demo-caption{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);max-width:1100px;width:calc(100% - 120px);
  z-index:2147483644;pointer-events:none;background:rgba(15,23,42,.94);color:#fff;border-radius:14px!important;
  padding:16px 24px;box-shadow:0 12px 40px rgba(0,0,0,.35);font:400 19px/1.45 system-ui,sans-serif;
  display:flex;gap:18px;align-items:flex-start;animation:demo-in .35s ease-out}
#demo-caption .step{flex:none;background:#f59e0b;color:#111;font-weight:700;border-radius:8px;padding:4px 10px;font-size:15px;margin-top:2px}
#demo-caption b{display:block;font-size:21px;margin-bottom:2px}
@keyframes demo-in{from{opacity:0;transform:translate(-50%,12px)}}
#demo-title{position:fixed;inset:0;z-index:2147483646;pointer-events:none;display:flex;flex-direction:column;
  justify-content:center;align-items:center;text-align:center;background:linear-gradient(135deg,#0f172a 0%,#1e3a5f 60%,#0f766e 100%);
  color:#fff;font-family:system-ui,sans-serif;animation:demo-fade .5s ease-out}
#demo-title .kicker{font:700 20px/1 system-ui;letter-spacing:.2em;text-transform:uppercase;color:#fbbf24}
#demo-title h1{font:800 58px/1.15 system-ui;margin:22px 0 18px;max-width:1300px}
#demo-title p{font:400 26px/1.5 system-ui;color:#cbd5e1;max-width:1100px;margin:0}
@keyframes demo-fade{from{opacity:0}}
#demo-msg{position:fixed;right:40px;top:110px;width:500px;z-index:2147483643;pointer-events:none;
  font-family:system-ui,sans-serif;border-radius:18px!important;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.35);
  animation:demo-slide .45s cubic-bezier(.2,.8,.2,1)}
@keyframes demo-slide{from{opacity:0;transform:translateX(60px)}}
#demo-msg .hd{display:flex;align-items:center;gap:12px;padding:14px 18px;color:#fff;font-weight:700;font-size:17px}
#demo-msg .hd .ic{width:34px;height:34px;border-radius:50%!important;background:rgba(255,255,255,.22);display:grid;place-items:center;font-size:18px}
#demo-msg .hd small{display:block;font-weight:400;opacity:.85;font-size:13px}
#demo-msg .bd{background:#fff;color:#0f172a;padding:16px 18px;font-size:16px;line-height:1.5}
#demo-msg .meta{font-size:13px;color:#475569;margin-bottom:8px}
#demo-msg .meta div{margin:1px 0}
#demo-msg .subj{font-weight:700;margin-bottom:8px}
#demo-msg .txt{white-space:pre-wrap}
#demo-msg.whatsapp .bd,#demo-msg.sms .bd{background:#e7ddd3}
#demo-msg.sms .bd{background:#eef2f7}
#demo-msg .bubble{background:#fff;border-radius:12px!important;padding:10px 14px;box-shadow:0 1px 1px rgba(0,0,0,.12);white-space:pre-wrap}
#demo-msg.whatsapp .bubble{background:#dcf8c6}
#demo-msg .ft{background:#f8fafc;color:#334155;font-size:13px;padding:9px 18px;border-top:1px solid #e2e8f0}
#demo-msg .ft.ok{background:#ecfdf5;color:#065f46}
#demo-msg .ft.no{background:#fef2f2;color:#991b1b}
`

/** Background painted while a page loads (the app's own colour once seen; avoids white flashes). */
let loadingBackground = process.env.E2E_DEMO_BG || '#0f172a'

/**
 * Remember the app's background so the next recording loads on the same colour.
 * @param {import('@playwright/test').Page} page
 */
export async function rememberBackground(page) {
  const bg = await page
    .evaluate(() => getComputedStyle(document.body).backgroundColor)
    .catch(() => '')
  if (bg && !/rgba\(0, 0, 0, 0\)|transparent/.test(bg)) loadingBackground = bg
}

/**
 * Install the cursor and overlay styles on every document the page loads, and start the video on
 * the app's background colour rather than a blank white page.
 * @param {import('@playwright/test').Page} page
 */
export async function installPresenter(page) {
  await page.setContent(`<html style="background:${loadingBackground}"><body></body></html>`)
  // Page HTML only (not modules, assets or /api): paint the app's colour until its CSS applies.
  const bg = loadingBackground
  await page.route(
    (url) =>
      /^https?:$/.test(url.protocol) &&
      !/\.[a-z0-9]+$/i.test(url.pathname) &&
      !/^\/(api|src|node_modules|@|portal-api)\b/.test(url.pathname),
    async (route) => {
      if (route.request().resourceType() !== 'document') return route.continue()
      const res = await route.fetch()
      const type = res.headers()['content-type'] || ''
      if (!type.includes('text/html')) return route.fulfill({ response: res })
      const body = (await res.text()).replace('<head>', `<head><style>html{background:${bg}}</style>`)
      return route.fulfill({ response: res, body })
    },
  )
  await page.addInitScript((css) => {
    const boot = () => {
      if (document.getElementById('demo-style')) return
      const st = document.createElement('style')
      st.id = 'demo-style'
      st.textContent = css
      document.head.appendChild(st)
      const c = document.createElement('div')
      c.id = 'demo-cursor'
      document.body.appendChild(c)
      const w = /** @type {any} */ (window)
      const pos = w.__demoCursor || { x: -40, y: -40 }
      c.style.left = `${pos.x}px`
      c.style.top = `${pos.y}px`
      window.addEventListener(
        'mousemove',
        (e) => {
          c.style.left = `${e.clientX}px`
          c.style.top = `${e.clientY}px`
          try {
            sessionStorage.setItem('demo-cursor', JSON.stringify({ x: e.clientX, y: e.clientY }))
          } catch {
            /* ignore */
          }
        },
        true,
      )
      window.addEventListener('mousedown', (e) => {
        c.classList.add('down')
        const r = document.createElement('div')
        r.className = 'demo-ripple'
        r.style.left = `${e.clientX}px`
        r.style.top = `${e.clientY}px`
        document.body.appendChild(r)
        setTimeout(() => r.remove(), 700)
      }, true)
      window.addEventListener('mouseup', () => c.classList.remove('down'), true)
    }
    try {
      const saved = sessionStorage.getItem('demo-cursor')
      if (saved) /** @type {any} */ (window).__demoCursor = JSON.parse(saved)
    } catch {
      /* ignore */
    }
    if (document.body) boot()
    else document.addEventListener('DOMContentLoaded', boot)
  }, OVERLAY_CSS)
}

/** @param {import('@playwright/test').Page} page */
async function ensureStyles(page) {
  await page.evaluate((css) => {
    if (document.getElementById('demo-style')) return
    const st = document.createElement('style')
    st.id = 'demo-style'
    st.textContent = css
    document.head.appendChild(st)
  }, OVERLAY_CSS)
}

/**
 * Full-screen chapter card (fades out after `ms`).
 * @param {import('@playwright/test').Page} page
 * @param {{ kicker: string, title: string, subtitle?: string }} card
 * @param {number} [ms]
 */
export async function titleCard(page, card, ms = 4200) {
  await ensureStyles(page)
  await page.evaluate((c) => {
    document.getElementById('demo-title')?.remove()
    const el = document.createElement('div')
    el.id = 'demo-title'
    const k = document.createElement('div')
    k.className = 'kicker'
    k.textContent = c.kicker
    const h = document.createElement('h1')
    h.textContent = c.title
    el.append(k, h)
    if (c.subtitle) {
      const p = document.createElement('p')
      p.textContent = c.subtitle
      el.append(p)
    }
    document.body.appendChild(el)
  }, card)
  await hold(page, ms)
  await page.evaluate(() => document.getElementById('demo-title')?.remove())
}

/**
 * Caption bar at the bottom of the screen; stays until replaced or cleared.
 * @param {import('@playwright/test').Page} page
 * @param {string} title
 * @param {string} [text]
 * @param {{ step?: string, ms?: number }} [opts]
 */
export async function caption(page, title, text = '', opts = {}) {
  await ensureStyles(page)
  await page.evaluate(
    ({ title: t, text: x, step }) => {
      document.getElementById('demo-caption')?.remove()
      const el = document.createElement('div')
      el.id = 'demo-caption'
      if (step) {
        const s = document.createElement('span')
        s.className = 'step'
        s.textContent = step
        el.append(s)
      }
      const body = document.createElement('div')
      const b = document.createElement('b')
      b.textContent = t
      body.append(b)
      if (x) body.append(document.createTextNode(x))
      el.append(body)
      document.body.appendChild(el)
    },
    { title, text, step: opts.step || '' },
  )
  await hold(page, opts.ms ?? 3800)
}

/** @param {import('@playwright/test').Page} page */
export async function clearCaption(page) {
  await page.evaluate(() => document.getElementById('demo-caption')?.remove()).catch(() => {})
}

const CHANNEL_STYLE = {
  email: { bg: '#2563eb', icon: '✉', label: 'New e-mail' },
  whatsapp: { bg: '#128c7e', icon: '✆', label: 'WhatsApp message' },
  sms: { bg: '#475569', icon: '✉', label: 'SMS' },
}

/**
 * Mock inbound message card (what the client sent), shown top-right.
 * @param {import('@playwright/test').Page} page
 * @param {{ channel: 'email'|'whatsapp'|'sms', from: string, fromName?: string, to: string,
 *   subject?: string, body: string, footer?: string, footerTone?: 'ok'|'no'|'' }} msg
 * @param {number} [ms]
 */
export async function showIncoming(page, msg, ms = 6000) {
  await ensureStyles(page)
  const style = CHANNEL_STYLE[msg.channel]
  await page.evaluate(
    ({ m, s }) => {
      document.getElementById('demo-msg')?.remove()
      const el = document.createElement('div')
      el.id = 'demo-msg'
      el.className = m.channel
      const hd = document.createElement('div')
      hd.className = 'hd'
      hd.style.background = s.bg
      const ic = document.createElement('span')
      ic.className = 'ic'
      ic.textContent = s.icon
      const t = document.createElement('div')
      t.textContent = m.channel === 'email' ? s.label : m.fromName || m.from
      const sm = document.createElement('small')
      sm.textContent = m.channel === 'email' ? `to ${m.to}` : `${s.label} · ${m.from} → ${m.to}`
      t.append(sm)
      hd.append(ic, t)
      const bd = document.createElement('div')
      bd.className = 'bd'
      if (m.channel === 'email') {
        const meta = document.createElement('div')
        meta.className = 'meta'
        const f = document.createElement('div')
        f.textContent = `From: ${m.fromName ? `${m.fromName} <${m.from}>` : m.from}`
        const to = document.createElement('div')
        to.textContent = `To: ${m.to}`
        meta.append(f, to)
        const subj = document.createElement('div')
        subj.className = 'subj'
        subj.textContent = m.subject || ''
        const txt = document.createElement('div')
        txt.className = 'txt'
        txt.textContent = m.body
        bd.append(meta, subj, txt)
      } else {
        const bub = document.createElement('div')
        bub.className = 'bubble'
        bub.textContent = m.body
        bd.append(bub)
      }
      el.append(hd, bd)
      if (m.footer) {
        const ft = document.createElement('div')
        ft.className = `ft ${m.footerTone || ''}`
        ft.textContent = m.footer
        el.append(ft)
      }
      document.body.appendChild(el)
    },
    { m: msg, s: style },
  )
  await hold(page, ms)
}

/**
 * Update the footer line of the visible message card (e.g. "Received by the CRM ✓").
 * @param {import('@playwright/test').Page} page
 * @param {string} text
 * @param {'ok'|'no'|''} [tone]
 */
export async function messageFooter(page, text, tone = '') {
  await page.evaluate(
    ({ text: t, tone: k }) => {
      const el = document.getElementById('demo-msg')
      if (!el) return
      let ft = el.querySelector('.ft')
      if (!ft) {
        ft = document.createElement('div')
        el.append(ft)
      }
      ft.className = `ft ${k}`
      ft.textContent = t
    },
    { text, tone },
  )
}

/** @param {import('@playwright/test').Page} page */
export async function hideIncoming(page) {
  await page.evaluate(() => document.getElementById('demo-msg')?.remove()).catch(() => {})
}

/**
 * Glide the cursor to the element and draw a highlight ring around it.
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').Locator} target
 * @param {{ label?: string, ms?: number }} [opts]
 */
export async function spotlight(page, target, opts = {}) {
  await target.scrollIntoViewIfNeeded()
  let box = await target.boundingBox()
  if (!box) return
  const vh = page.viewportSize()?.height || 900
  // Keep targets clear of the caption bar at the bottom (and the sticky header at the top).
  if (box.y + box.height > vh - 190 || box.y < 90) {
    await target.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    box = (await target.boundingBox()) || box
  }
  await ensureStyles(page)
  if (PACE > 0) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {
      steps: Math.max(4, Math.round(22 * Math.min(PACE, 1.5))),
    })
  }
  await page.evaluate(
    ({ b, label }) => {
      let ring = document.getElementById('demo-ring')
      if (!ring) {
        ring = document.createElement('div')
        ring.id = 'demo-ring'
        document.body.appendChild(ring)
      }
      ring.style.left = `${b.x - 6}px`
      ring.style.top = `${b.y - 6}px`
      ring.style.width = `${b.width + 12}px`
      ring.style.height = `${b.height + 12}px`
      ring.replaceChildren()
      if (label) {
        const l = document.createElement('span')
        l.id = 'demo-ring-label'
        l.textContent = label
        ring.append(l)
      }
    },
    { b: box, label: opts.label || '' },
  )
  await hold(page, opts.ms ?? 1100)
}

/** @param {import('@playwright/test').Page} page */
export async function clearSpotlight(page) {
  await page.evaluate(() => document.getElementById('demo-ring')?.remove()).catch(() => {})
}

/**
 * Spotlight, then click.
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').Locator} target
 * @param {{ label?: string, ms?: number }} [opts]
 */
export async function demoClick(page, target, opts = {}) {
  await spotlight(page, target, { ms: 700, ...opts })
  await clearSpotlight(page)
  await target.click()
  await hold(page, 900)
}

/**
 * Type like a person (visible keystrokes), after clearing the field.
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').Locator} target
 * @param {string} text
 */
export async function demoType(page, target, text) {
  await spotlight(page, target, { ms: 500 })
  await clearSpotlight(page)
  await target.click()
  await target.fill('')
  await target.pressSequentially(text, { delay: paced(55) })
  await hold(page, 600)
}

/**
 * Choose an option in a native select, with the spotlight on it.
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').Locator} target
 * @param {string} value
 */
export async function demoSelect(page, target, value) {
  await spotlight(page, target, { ms: 600 })
  await clearSpotlight(page)
  await target.selectOption(value)
  await hold(page, 700)
}
