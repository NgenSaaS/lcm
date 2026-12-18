import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { FormField, isLowConfidence } from './FormField'

describe('isLowConfidence', () => {
  it('treats 0.84 as low and 0.85 as ok', () => {
    expect(isLowConfidence(0.84)).toBe(true)
    expect(isLowConfidence(0.85)).toBe(false)
    expect(isLowConfidence(undefined)).toBe(false)
  })
})

describe('FormField confidence', () => {
  it('marks 0.84 as low without using aria-invalid', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const el = document.createElement('div')
    document.body.appendChild(el)
    const root = createRoot(el)
    await act(async () => {
      root.render(
        <FormField htmlFor="hsCode" confidence={0.84} label="HS">
          <input id="hsCode" aria-invalid="false" />
        </FormField>,
      )
    })
    expect(el.querySelector('[data-confidence="low"]')).toBeTruthy()
    expect(el.querySelector('[aria-invalid="false"]')).toBeTruthy()
    expect(el.textContent).toContain('Low confidence — verify')
    root.unmount()
    el.remove()
  })

  it('does not mark 0.85 as low', async () => {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const root = createRoot(el)
    await act(async () => {
      root.render(
        <FormField htmlFor="hsCode" confidence={0.85} label="HS">
          <input id="hsCode" aria-invalid="false" />
        </FormField>,
      )
    })
    expect(el.querySelector('[data-confidence="low"]')).toBeNull()
    expect(el.textContent).not.toContain('Low confidence — verify')
    root.unmount()
    el.remove()
  })
})
