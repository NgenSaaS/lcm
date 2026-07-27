import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import {
  getRequestLoadingSnapshot,
  resetRequestLoading,
  subscribeRequestLoading,
  trackRequestEnd,
  trackRequestStart,
  withRequestLoading,
} from './requestLoading'

describe('requestLoading', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    while (getRequestLoadingSnapshot().pending > 0) trackRequestEnd()
    vi.runAllTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('tracks nested requests', () => {
    trackRequestStart()
    trackRequestStart()
    expect(getRequestLoadingSnapshot().pending).toBe(2)
    trackRequestEnd()
    expect(getRequestLoadingSnapshot().pending).toBe(1)
    trackRequestEnd()
    expect(getRequestLoadingSnapshot().pending).toBe(0)
  })

  it('shows overlay after delay when requests are in flight', () => {
    trackRequestStart()
    expect(getRequestLoadingSnapshot().visible).toBe(false)
    vi.advanceTimersByTime(250)
    expect(getRequestLoadingSnapshot().visible).toBe(true)
    trackRequestEnd()
    vi.advanceTimersByTime(500)
    expect(getRequestLoadingSnapshot().visible).toBe(false)
  })

  it('withRequestLoading wraps async work', async () => {
    const p = withRequestLoading(async () => 'ok')
    vi.advanceTimersByTime(250)
    await expect(p).resolves.toBe('ok')
    vi.advanceTimersByTime(500)
    expect(getRequestLoadingSnapshot().pending).toBe(0)
  })

  it('reuses cached snapshot when values are unchanged', () => {
    const a = getRequestLoadingSnapshot()
    const b = getRequestLoadingSnapshot()
    expect(a).toBe(b)
  })

  it('resetRequestLoading clears a stuck overlay', () => {
    trackRequestStart()
    trackRequestStart()
    vi.advanceTimersByTime(250)
    expect(getRequestLoadingSnapshot().visible).toBe(true)
    expect(getRequestLoadingSnapshot().pending).toBe(2)
    resetRequestLoading()
    expect(getRequestLoadingSnapshot().pending).toBe(0)
    expect(getRequestLoadingSnapshot().visible).toBe(false)
  })
})
