import { describe, expect, it } from 'vitest'
import { agentState, MAPPING_FIELDS } from './TallyAgentPanel'

describe('agentState', () => {
  it('reads a paired PC in plain words', () => {
    expect(agentState({ revokedAt: 'x', revokedReason: 'uninstalled' })).toBe('Uninstalled')
    expect(agentState({ revokedAt: 'x', revokedReason: 'revoked' })).toBe('Revoked')
    expect(agentState({ paused: true, online: true })).toBe('Paused')
    expect(agentState({ online: false })).toBe('Offline')
    expect(agentState({ online: true, tallyReachable: false })).toBe('Waiting for Tally')
    expect(agentState({ online: true, tallyReachable: true })).toBe('Online')
  })

  it('asks for the two required mapping fields', () => {
    expect(MAPPING_FIELDS.filter((f) => f.required).map((f) => f.key)).toEqual(['salesLedger', 'stateCode'])
  })
})
