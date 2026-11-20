import { describe, expect, it } from 'vitest'
import { scrollProgressSegments } from './MarketingScrollProgress'

describe('scroll progress bar', () => {
  it('fills red over the first half of the page, then blue over the second', () => {
    expect(scrollProgressSegments(0)).toEqual({ red: 0, blue: 0 })
    expect(scrollProgressSegments(0.25)).toEqual({ red: 25, blue: 0 })
    expect(scrollProgressSegments(0.5)).toEqual({ red: 50, blue: 0 })
    expect(scrollProgressSegments(0.75)).toEqual({ red: 50, blue: 25 })
    expect(scrollProgressSegments(1)).toEqual({ red: 50, blue: 50 })
  })

  it('clamps out-of-range and missing values', () => {
    expect(scrollProgressSegments(-1)).toEqual({ red: 0, blue: 0 })
    expect(scrollProgressSegments(3)).toEqual({ red: 50, blue: 50 })
    expect(scrollProgressSegments(undefined)).toEqual({ red: 0, blue: 0 })
  })
})
