// @ts-check
/**
 * Lead auto-capture test harness: CRM API setup calls plus simulated provider webhooks
 * (Brevo inbound e-mail, Exotel WhatsApp and SMS) delivered to the lead-ingest service.
 *
 * Environment
 *   E2E_BASE_URL               CRM web app (also used for /api unless E2E_API_URL is set)
 *   E2E_API_URL                CRM API origin when it is not served under the web app
 *   E2E_LEAD_INGEST_URL        lead-ingest service (default http://127.0.0.1:8090)
 *   E2E_LEAD_INGEST_TOKEN      LEAD_INGEST_WEBHOOK_TOKEN of that service (empty in dev)
 *   E2E_LEAD_DEMO_TAG          suffix that keeps identities unique per run. Default: a fresh
 *                              tag each run. Set it to an empty value for clean addresses when
 *                              recording on a fresh tenant (re-runs then hit duplicate detection).
 *   E2E_TENANT_SLUG            tenant (sent as X-Tenant-Slug to local dev APIs)
 */
import { expect, request as pwRequest } from '@playwright/test'
import { roles, tenantSlug } from '../fixtures/roles.js'

const strip = (u) => String(u || '').trim().replace(/\/$/, '')

const autoTag = Date.now().toString(36).slice(-4)
const TAG =
  process.env.E2E_LEAD_DEMO_TAG === undefined ? autoTag : String(process.env.E2E_LEAD_DEMO_TAG).trim()

export const leadEnv = {
  webBase: strip(process.env.E2E_BASE_URL) || 'http://127.0.0.1:5173',
  apiBase: strip(process.env.E2E_API_URL) || strip(process.env.E2E_BASE_URL) || 'http://127.0.0.1:5173',
  ingestBase: strip(process.env.E2E_LEAD_INGEST_URL) || 'http://127.0.0.1:8090',
  ingestToken: String(process.env.E2E_LEAD_INGEST_TOKEN || ''),
  tag: TAG,
}

/** Deterministic 5 digits from the run tag (for phone numbers). */
function digits(seed, salt) {
  if (!seed) return { a: '45678', b: '11223', c: '55667' }[salt]
  let h = 0
  for (const ch of `${seed}:${salt}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return String(10000 + (h % 90000))
}

const plus = (local) => (TAG ? `${local}+${TAG}` : local)

/** The cast of the demo: one sales member, two client companies and a stranger. */
export const cast = {
  salesEmailChannel: `${plus('sales.desk')}@alphafreight.demo`,
  salesWhatsApp: `+91 90030 ${digits(TAG, 'a')}`,
  kaveri: {
    name: 'Kaveri Exports Pvt Ltd',
    city: 'Chennai',
    contactName: 'Priya Raman',
    email: `${plus('priya.raman')}@kaveriexports.demo`,
    whatsapp: `+91 98400 ${digits(TAG, 'b')}`,
  },
  coromandel: {
    name: 'Coromandel Agro Foods',
    city: 'Coimbatore',
    contactName: 'Arun Kumar',
    phone: `+91 98840 ${digits(TAG, 'c')}`,
  },
  stranger: { email: 'deals@unknown-shipper.demo', name: 'Unknown Shipper' },
}

/** E.164-ish form used by the providers (digits with a leading +). */
export const e164 = (s) => `+${String(s).replace(/\D/g, '')}`

let seq = 0
const msgId = (label) => `${label}-${TAG || 'demo'}-${Date.now().toString(36)}-${(seq += 1)}`

export class LeadHarness {
  /** @param {import('@playwright/test').APIRequestContext} api @param {string} token */
  constructor(api, token) {
    this.api = api
    this.token = token
    /** @type {Record<string, any>} */
    this.state = {}
  }

  static headers(token) {
    const slug = tenantSlug()
    return {
      'Content-Type': 'application/json',
      ...(slug && slug !== 'default' ? { 'X-Tenant-Slug': slug } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }
  }

  /** @param {'sales'|'admin'|'boss'} role */
  static async login(role = 'sales') {
    const api = await pwRequest.newContext({ baseURL: leadEnv.apiBase, ignoreHTTPSErrors: true })
    const { email, password } = roles[role]
    const res = await api.post('/api/auth/login', {
      headers: LeadHarness.headers(''),
      data: { email, password },
    })
    expect(res.ok(), `login ${email}: ${res.status()} ${await res.text()}`).toBeTruthy()
    const body = await res.json()
    const token = body.token || body.accessToken
    expect(token, 'login returned a token').toBeTruthy()
    return new LeadHarness(api, token)
  }

  /**
   * Browser storage state carrying this API session's cookies (the web app uses a cookie
   * session), so recorded chapters start signed in without another login — the API allows only
   * a few logins per IP every 15 minutes. Null when the API is on another origin than the app.
   * @returns {Promise<any>}
   */
  async browserState() {
    if (new URL(leadEnv.apiBase).origin !== new URL(leadEnv.webBase).origin) return null
    const st = await this.api.storageState()
    if (!st.cookies.length) return null
    const slug = tenantSlug()
    const tours = { admin: true, sales: true, pricing: true, boss: true, client_portal: true }
    return {
      cookies: st.cookies,
      origins: [
        {
          origin: new URL(leadEnv.webBase).origin,
          localStorage: [
            { name: 'logistics-crm-app-tour-completed', value: JSON.stringify(tours) },
            ...(slug && slug !== 'default' ? [{ name: 'lcm_dev_tenant_slug', value: slug }] : []),
          ],
        },
      ],
    }
  }

  async get(path) {
    const res = await this.api.get(path, { headers: LeadHarness.headers(this.token) })
    expect(res.ok(), `GET ${path}: ${res.status()} ${await res.text()}`).toBeTruthy()
    return res.json()
  }

  async post(path, data) {
    const res = await this.api.post(path, { headers: LeadHarness.headers(this.token), data })
    expect(res.ok(), `POST ${path}: ${res.status()} ${await res.text()}`).toBeTruthy()
    const text = await res.text()
    return text ? JSON.parse(text) : {}
  }

  // ── Sales channels ────────────────────────────────────────────────────────────────────────

  async myChannels() {
    return (await this.get('/api/me/channels')).items || []
  }

  /** @param {string} identifier @param {string} [channel] */
  async findChannel(identifier, channel) {
    const key = (s) => (String(s).includes('@') ? String(s).trim().toLowerCase() : String(s).replace(/\D/g, ''))
    return (await this.myChannels()).find(
      (c) => key(c.identifier) === key(identifier) && (!channel || c.channel === channel),
    )
  }

  /** Wait until the channel reports verified (webhooks are processed asynchronously). */
  async waitChannelVerified(identifier, channel, timeout = 45_000) {
    await expect
      .poll(async () => (await this.findChannel(identifier, channel))?.verificationStatus, {
        timeout,
        intervals: [500, 1000],
      })
      .toBe('verified')
  }

  /**
   * Registered + verified, whatever the starting point (used when a chapter runs on its own).
   * @param {'email'|'whatsapp'|'sms'} channel
   */
  async ensureVerifiedChannel(channel, identifier) {
    let c = await this.findChannel(identifier, channel)
    if (c?.verificationStatus === 'verified') return c
    const res = c
      ? await this.post(`/api/me/channels/${encodeURIComponent(c.id)}/verification`, {})
      : await this.post('/api/me/channels', { channel, identifier })
    const code = res.verification?.code
    expect(code, 'verification code issued').toBeTruthy()
    await this.sendVerificationProof(channel, identifier, code)
    await this.waitChannelVerified(identifier, channel)
    return this.findChannel(identifier, channel)
  }

  /** The sales member proves ownership by sending the code to their own channel. */
  async sendVerificationProof(channel, identifier, code) {
    if (channel === 'email') {
      return this.sendEmail({
        from: identifier,
        fromName: 'Sales desk',
        to: identifier,
        subject: `Verification ${code}`,
        body: code,
      })
    }
    if (channel === 'sms') return this.sendSms({ from: identifier, to: identifier, text: code })
    return this.sendWhatsApp({ from: identifier, to: identifier, text: code, name: 'Sales desk' })
  }

  // ── Clients ───────────────────────────────────────────────────────────────────────────────

  /** Create the client for this run (dedupe is per client, so each run gets its own). */
  async ensureClient(key, c) {
    if (this.state[`client:${key}`]) return this.state[`client:${key}`]
    const res = await this.post('/api/clients', {
      name: c.name,
      email: c.email || undefined,
      phone: c.phone || c.whatsapp || undefined,
      city: c.city,
      country: 'IN',
      contactPersonName: c.contactName,
      status: 'Active',
    })
    expect(res.id, 'client id').toBeTruthy()
    this.state[`client:${key}`] = res.id
    return res.id
  }

  async contacts(clientId) {
    return (await this.get(`/api/clients/${encodeURIComponent(clientId)}/contact-identifiers`)).items || []
  }

  /** @param {'email'|'whatsapp'|'phone'} kind */
  async ensureContact(clientId, kind, identifier, contactName) {
    const digitsOnly = (s) => String(s).replace(/\D/g, '')
    const have = (await this.contacts(clientId)).some(
      (x) =>
        x.kind === kind &&
        (String(x.identifier).toLowerCase() === identifier.toLowerCase() ||
          (kind !== 'email' && digitsOnly(x.identifier) === digitsOnly(identifier))),
    )
    if (!have) {
      await this.post(`/api/clients/${encodeURIComponent(clientId)}/contact-identifiers`, {
        kind,
        identifier,
        contactName,
      })
    }
  }

  // ── Inbound webhooks (what the providers would post) ─────────────────────────────────────

  async webhook(path, data) {
    const headers = { 'Content-Type': 'application/json' }
    if (leadEnv.ingestToken) headers['X-Webhook-Token'] = leadEnv.ingestToken
    const res = await this.api.post(`${leadEnv.ingestBase}${path}`, { headers, data })
    expect(res.ok(), `webhook ${path}: ${res.status()} ${await res.text()}`).toBeTruthy()
    return res.json()
  }

  /**
   * @param {{ from: string, fromName?: string, to: string, subject: string, body: string,
   *   messageId?: string, replyTo?: string }} m
   */
  async sendEmail(m) {
    const id = m.messageId || `${msgId('mail')}@${m.from.split('@')[1] || 'mail.demo'}`
    const item = {
      Uuid: [id],
      MessageId: `<${id}>`,
      From: { Name: m.fromName || '', Address: m.from },
      To: [{ Address: m.to }],
      Subject: m.subject,
      RawTextBody: m.body,
      SentAtDate: new Date().toUTCString(),
      ...(m.replyTo
        ? { InReplyTo: `<${m.replyTo}>`, Headers: { References: `<${m.replyTo}>` } }
        : {}),
    }
    const res = await this.webhook('/v1/webhooks/email', { items: [item] })
    return { ...res, messageId: id }
  }

  /** @param {{ from: string, to: string, text: string, name?: string }} m */
  async sendWhatsApp(m) {
    const sid = msgId('wa')
    return this.webhook('/v1/webhooks/whatsapp', {
      whatsapp: {
        messages: [
          {
            callback_type: 'incoming_message',
            sid,
            from: e164(m.from),
            to: e164(m.to),
            profile_name: m.name || '',
            timestamp: new Date().toISOString(),
            content: { type: 'text', text: { body: m.text } },
          },
        ],
      },
    })
  }

  /** @param {{ from: string, to: string, text: string }} m */
  async sendSms(m) {
    return this.webhook('/v1/webhooks/sms', {
      SmsSid: msgId('sms'),
      From: e164(m.from),
      To: e164(m.to),
      Body: m.text,
      Date: new Date().toISOString(),
    })
  }

  // ── Drafts ────────────────────────────────────────────────────────────────────────────────

  async drafts(bucket = 'pending', q = '') {
    const qs = new URLSearchParams({ bucket, limit: '100', ...(q ? { q } : {}) })
    return (await this.get(`/api/automation/drafts?${qs}`)).items || []
  }

  /**
   * Wait for a draft for this client to appear in a bucket.
   * @param {string} clientId
   * @param {string} bucket
   * @param {(d: any) => boolean} [extra]
   */
  async waitForDraft(clientId, bucket, extra = () => true, timeout = 45_000) {
    let found = null
    await expect
      .poll(
        async () => {
          found = (await this.drafts(bucket)).find((d) => d.clientId === clientId && extra(d)) || null
          return Boolean(found)
        },
        { timeout, intervals: [500, 1000, 1500], message: `draft for ${clientId} in "${bucket}"` },
      )
      .toBe(true)
    return found
  }

  async draft(id) {
    return this.get(`/api/automation/drafts/${encodeURIComponent(id)}`)
  }

  async countForClient(clientId) {
    const buckets = ['pending', 'needs_clarification', 'incomplete', 'low_confidence', 'duplicates', 'auto_approved', 'approved', 'rejected']
    const seen = new Set()
    for (const b of buckets) {
      for (const d of await this.drafts(b)) if (d.clientId === clientId) seen.add(d.id)
    }
    return seen.size
  }

  async notifications() {
    return (await this.get('/api/notifications')).items || []
  }

  async dispose() {
    await this.api.dispose()
  }
}
