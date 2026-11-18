import { describe, it, expect } from 'vitest'
import { computeMyDayLocal, kpiDelta, localPeriods } from './dashboardInsights'

describe('kpiDelta', () => {
  it('says up / down with a percentage', () => {
    expect(kpiDelta(12, 10)).toEqual({ direction: 'up', text: 'Up 20% on last month (10)' })
    expect(kpiDelta(5, 10).direction).toBe('down')
    expect(kpiDelta(5, 10).text).toBe('Down 50% on last month (10)')
  })
  it('handles zero and equal periods without dividing by zero', () => {
    expect(kpiDelta(0, 0).direction).toBe('none')
    expect(kpiDelta(3, 0)).toEqual({ direction: 'up', text: 'Up from none in last month' })
    expect(kpiDelta(4, 4).direction).toBe('flat')
  })
  it('formats money', () => {
    expect(kpiDelta(1500, 1000, { money: true }).text).toBe('Up 50% on last month ($1,000)')
  })
})

describe('computeMyDayLocal', () => {
  const now = new Date('2026-11-18T09:00:00')
  const base = { clientId: 'c1', createdAt: '2026-11-10T10:00:00Z' }
  const enquiries = [
    { ...base, id: 'a', status: 'In Progress', assignedSalesUserId: 'me', followUpDate: '2026-11-17' },
    { ...base, id: 'b', status: 'Quoted', assignedSalesUserId: '', followUpDate: '2026-11-18' },
    { ...base, id: 'c', status: 'In Progress', assignedSalesUserId: 'me', followUpDate: '2026-11-19' },
    { ...base, id: 'd', status: 'Closed', assignedSalesUserId: 'me', followUpDate: '2026-11-01' },
    { ...base, id: 'e', status: 'In Progress', assignedSalesUserId: 'other', followUpDate: '2026-11-17' },
    { ...base, id: 'f', status: 'In Progress', assignedSalesUserId: 'me', followUpDate: 'next week' },
    { ...base, id: 'g', status: 'New', assignedSalesUserId: 'me' },
    { ...base, id: 'h', status: 'New', assignedSalesUserId: 'other' },
    { ...base, id: 'i', status: 'Quoted', assignedSalesUserId: 'me', enquiryValidUntil: '2026-11-21' },
    { ...base, id: 'j', status: 'Quoted', assignedSalesUserId: 'me', enquiryValidUntil: '2026-12-30' },
  ]
  const quotations = [
    { id: 'q1', status: 'Sent', enquiryId: 'a', clientId: 'c1', updatedAt: '2026-11-12T00:00:00Z', finalAmount: 900 },
    { id: 'q2', status: 'Sent', enquiryId: 'a', clientId: 'c1', updatedAt: '2026-11-17T00:00:00Z' },
    { id: 'q3', status: 'Sent', enquiryId: 'a', clientId: 'c1', updatedAt: '2026-11-12T00:00:00Z', clientRespondedAt: 'x' },
    { id: 'q4', status: 'Sent', enquiryId: 'e', clientId: 'c1', updatedAt: '2026-11-12T00:00:00Z' },
  ]
  const clients = [{ id: 'c1', companyName: 'Acme' }]

  it('shows a sales person their own and unassigned work', () => {
    const d = computeMyDayLocal({ enquiries, quotations, clients }, { userId: 'me', now })
    expect(d.scope).toBe('mine')
    expect(d.followUpsDue.items.map((x) => x.id)).toEqual(['a', 'b'])
    expect(d.newEnquiries.items.map((x) => x.id)).toEqual(['g'])
    expect(d.enquiriesExpiring.items.map((x) => x.id)).toEqual(['i'])
    expect(d.quotesAwaitingReply.items.map((x) => x.id)).toEqual(['q1'])
    expect(d.quotesAwaitingReply.items[0].clientName).toBe('Acme')
  })

  it('shows managers the whole team', () => {
    const d = computeMyDayLocal({ enquiries, quotations, clients }, { userId: 'boss', team: true, now })
    expect(d.followUpsDue.count).toBe(3)
    expect(d.newEnquiries.count).toBe(2)
    expect(d.quotesAwaitingReply.count).toBe(2)
  })
})

describe('localPeriods', () => {
  it('splits counts into this month and last month', () => {
    const now = new Date('2026-11-18T09:00:00')
    const p = localPeriods(
      {
        enquiries: [{ createdAt: '2026-11-02T10:00:00' }, { createdAt: '2026-10-20T10:00:00' }],
        invoices: [{ paymentStatus: 'Paid', paidAmount: 100, createdAt: '2026-11-03T10:00:00' }],
      },
      now,
    )
    expect(p.thisMonth.enquiries).toBe(1)
    expect(p.lastMonth.enquiries).toBe(1)
    expect(p.thisMonth.revenuePaid).toBe(100)
  })
})
