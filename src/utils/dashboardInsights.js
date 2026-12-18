/**
 * Pure helpers for the dashboard: KPI comparisons (UX-06) and a local-data version of
 * "My day" (UX-05) for the offline/demo mode. API mode uses GET /api/analytics/my-day.
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}/
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Describe the change from last period to this one in plain words.
 * @returns {{ direction: 'up' | 'down' | 'flat' | 'none', text: string }}
 */
export function kpiDelta(current, previous, { money = false, previousLabel = 'last month' } = {}) {
  const c = Number(current) || 0
  const p = Number(previous) || 0
  const fmt = (n) => (money ? formatMoney(n) : String(n))
  if (c === 0 && p === 0) return { direction: 'none', text: `None yet, same as ${previousLabel}` }
  if (c === p) return { direction: 'flat', text: `Same as ${previousLabel} (${fmt(p)})` }
  const direction = c > p ? 'up' : 'down'
  if (p === 0) return { direction, text: `Up from none in ${previousLabel}` }
  const pct = Math.round((Math.abs(c - p) / p) * 100)
  return {
    direction,
    text: `${direction === 'up' ? 'Up' : 'Down'} ${pct}% on ${previousLabel} (${fmt(p)})`,
  }
}

export function formatMoney(n) {
  const v = Number(n) || 0
  return `$${v.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
}

function monthLabel(d) {
  return d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
}

function inMonth(iso, start) {
  if (!iso) return false
  const t = new Date(iso).getTime()
  const end = new Date(start.getFullYear(), start.getMonth() + 1, 1).getTime()
  return t >= start.getTime() && t < end
}

/** Same shape as the API's `periods` field, from local store data. */
export function localPeriods({ enquiries = [], quotations = [], clients = [], invoices = [] }, now = new Date()) {
  const thisStart = new Date(now.getFullYear(), now.getMonth(), 1)
  const lastStart = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  const one = (start) => ({
    label: monthLabel(start),
    enquiries: enquiries.filter((e) => inMonth(e.createdAt, start)).length,
    quotations: quotations.filter((q) => inMonth(q.createdAt, start)).length,
    newClients: clients.filter((c) => inMonth(c.createdAt, start)).length,
    revenuePaid: invoices
      .filter((i) => i.paymentStatus === 'Paid' && inMonth(i.createdAt, start))
      .reduce((s, i) => s + (Number(i.paidAmount) || 0), 0),
  })
  return { thisMonth: one(thisStart), lastMonth: one(lastStart) }
}

function isoDay(v) {
  const s = String(v || '')
  return ISO_DATE.test(s) ? s.slice(0, 10) : null
}

function todayIso(now) {
  const d = new Date(now)
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

function addDaysIso(iso, n) {
  const d = new Date(`${iso}T00:00:00`)
  d.setDate(d.getDate() + n)
  return todayIso(d)
}

/**
 * "My day" from local data, mirroring the API rules: sales see their own and unassigned
 * enquiries, managers see everyone's. Lists are capped at `limit`; counts are not.
 */
export function computeMyDayLocal(
  { enquiries = [], quotations = [], clients = [] },
  { userId, team = false, now = new Date(), limit = 10 } = {},
) {
  const today = todayIso(now)
  const weekAhead = addDaysIso(today, 7)
  const mine = (e) => team || !e.assignedSalesUserId || e.assignedSalesUserId === userId
  const clientName = (id, fallback) => {
    const c = clients.find((x) => x.id === id)
    return c?.companyName || c?.clientName || fallback || ''
  }
  const enquiryItem = (e, due) => ({
    id: e.id,
    enquiryId: e.enquiryId,
    clientName: clientName(e.clientId, e.customerCompanyName),
    status: e.status,
    originCity: e.originCity,
    destCity: e.destCity,
    dueDate: due,
    ageDays: Math.max(0, Math.floor((now.getTime() - new Date(e.createdAt || now).getTime()) / DAY_MS)),
  })
  const pack = (rows) => ({ count: rows.length, items: rows.slice(0, limit) })
  const open = enquiries.filter((e) => e.status !== 'Closed' && mine(e))

  const followUps = open
    .filter((e) => isoDay(e.followUpDate) && isoDay(e.followUpDate) <= today)
    .sort((a, b) => isoDay(a.followUpDate).localeCompare(isoDay(b.followUpDate)))
    .map((e) => enquiryItem(e, isoDay(e.followUpDate)))
  const fresh = enquiries
    .filter((e) => e.status === 'New' && mine(e))
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')))
    .map((e) => enquiryItem(e, null))
  const expiring = open
    .filter((e) => {
      const d = isoDay(e.enquiryValidUntil)
      return d && d >= today && d <= weekAhead
    })
    .sort((a, b) => isoDay(a.enquiryValidUntil).localeCompare(isoDay(b.enquiryValidUntil)))
    .map((e) => enquiryItem(e, isoDay(e.enquiryValidUntil)))
  const threeDaysAgo = now.getTime() - 3 * DAY_MS
  const quotes = quotations
    .filter((q) => {
      if (q.status !== 'Sent' || q.clientRespondedAt) return false
      const t = new Date(q.updatedAt || q.createdAt || now).getTime()
      if (t >= threeDaysAgo) return false
      const e = enquiries.find((x) => x.id === q.enquiryId)
      return !e || mine(e)
    })
    .sort((a, b) => String(a.updatedAt || a.createdAt).localeCompare(String(b.updatedAt || b.createdAt)))
    .map((q) => ({
      id: q.id,
      quoteId: q.quoteId,
      clientName: clientName(q.clientId, ''),
      finalAmount: Number(q.finalAmount) || 0,
      daysWaiting: Math.floor((now.getTime() - new Date(q.updatedAt || q.createdAt || now).getTime()) / DAY_MS),
    }))

  return {
    scope: team ? 'team' : 'mine',
    followUpsDue: pack(followUps),
    newEnquiries: pack(fresh),
    quotesAwaitingReply: pack(quotes),
    enquiriesExpiring: pack(expiring),
  }
}
