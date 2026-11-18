import { describe, expect, it } from 'vitest'
import { passwordProblems } from './userShared'

describe('passwordProblems', () => {
  it('matches the server policy', () => {
    expect(passwordProblems('short')).toHaveLength(4)
    expect(passwordProblems('Strong!Pass#2026')).toEqual([])
    expect(passwordProblems('alllowercase1!x')).toEqual(['one uppercase letter'])
    expect(passwordProblems('NoSymbolHere2026')).toEqual(['one special character'])
    expect(passwordProblems('With-Dash-2026x')).toEqual([])
  })
})
