import { describe, it, expect } from 'vitest'
import { changedTargets, progressPct, targetsChanged, targetsSaveBody, toInputValue } from './targetsShared'

describe('targets helpers', () => {
  const saved = { team: { enquiries: '10', quotations: '', revenuePaid: '5000' }, u1: { enquiries: '4' } }

  it('finds only changed boxes', () => {
    const draft = { team: { enquiries: '10.0', quotations: '', revenuePaid: '6000' }, u1: { enquiries: '' } }
    expect(changedTargets(saved, draft)).toEqual({ team: { revenuePaid: '6000' }, u1: { enquiries: '' } })
    expect(targetsChanged(saved, saved)).toBe(false)
  })

  it('builds a save body with team and people separated', () => {
    const draft = { ...saved, team: { ...saved.team, quotations: '3' }, u2: { revenuePaid: '1200' } }
    expect(targetsSaveBody('2026-11', saved, draft)).toEqual({
      month: '2026-11',
      team: { quotations: '3' },
      people: [{ userId: 'u2', targets: { revenuePaid: '1200' } }],
    })
  })

  it('formats and measures progress', () => {
    expect(toInputValue(null)).toBe('')
    expect(toInputValue(2500)).toBe('2500')
    expect(progressPct(6, 10)).toBe(60)
    expect(progressPct(15, 10)).toBe(150)
    expect(progressPct(3, 0)).toBe(0)
  })
})
