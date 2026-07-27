/**
 * Global in-flight HTTP counter for axios + optional fetch wrappers.
 * Delayed overlay avoids flicker on fast requests; minimum visible time reduces flash.
 */

const SHOW_DELAY_MS = 200
const MIN_VISIBLE_MS = 320
const HIDE_DELAY_MS = 80

let pending = 0
let visible = false
let showTimer = null
let hideTimer = null
let shownAt = 0

/** @type {Set<(snap: RequestLoadingSnapshot) => void>} */
const listeners = new Set()

/** @typedef {{ pending: number, visible: boolean, active: boolean }} RequestLoadingSnapshot */

/** Stable empty snapshot for SSR / initial subscribe (required by useSyncExternalStore). */
export const REQUEST_LOADING_IDLE_SNAPSHOT = Object.freeze({
  pending: 0,
  visible: false,
  active: false,
})

/** @type {RequestLoadingSnapshot} */
let cachedSnapshot = REQUEST_LOADING_IDLE_SNAPSHOT

/** @returns {boolean} whether the cached snapshot reference changed */
function syncSnapshot() {
  const active = pending > 0
  if (
    cachedSnapshot.pending === pending &&
    cachedSnapshot.visible === visible &&
    cachedSnapshot.active === active
  ) {
    return false
  }
  cachedSnapshot = { pending, visible, active }
  return true
}

/** @returns {RequestLoadingSnapshot} */
export function getRequestLoadingSnapshot() {
  syncSnapshot()
  return cachedSnapshot
}

/** @param {(snap: RequestLoadingSnapshot) => void} listener */
export function subscribeRequestLoading(listener) {
  listeners.add(listener)
  listener(cachedSnapshot)
  return () => listeners.delete(listener)
}

function notify() {
  if (!syncSnapshot()) return
  listeners.forEach((fn) => fn(cachedSnapshot))
}

function clearShowTimer() {
  if (showTimer) {
    clearTimeout(showTimer)
    showTimer = null
  }
}

function clearHideTimer() {
  if (hideTimer) {
    clearTimeout(hideTimer)
    hideTimer = null
  }
}

function scheduleShow() {
  if (visible || showTimer) return
  showTimer = setTimeout(() => {
    showTimer = null
    if (pending > 0) {
      visible = true
      shownAt = Date.now()
      notify()
    }
  }, SHOW_DELAY_MS)
}

function scheduleHide() {
  clearShowTimer()
  if (!visible) {
    notify()
    return
  }
  const elapsed = Date.now() - shownAt
  const wait = Math.max(0, MIN_VISIBLE_MS - elapsed) + HIDE_DELAY_MS
  clearHideTimer()
  hideTimer = setTimeout(() => {
    hideTimer = null
    if (pending === 0) {
      visible = false
      notify()
    }
  }, wait)
}

export function trackRequestStart() {
  pending += 1
  if (pending === 1) scheduleShow()
  notify()
}

export function trackRequestEnd() {
  pending = Math.max(0, pending - 1)
  if (pending === 0) scheduleHide()
  else notify()
}

/** Force-clear the overlay (e.g. on logout) when a request storm left `pending` > 0. */
export function resetRequestLoading() {
  clearShowTimer()
  clearHideTimer()
  pending = 0
  visible = false
  shownAt = 0
  cachedSnapshot = REQUEST_LOADING_IDLE_SNAPSHOT
  listeners.forEach((fn) => fn(cachedSnapshot))
}

/** @param {import('axios').InternalAxiosRequestConfig} [config] */
export function shouldTrackAxiosRequest(config) {
  return config?.skipGlobalLoader !== true
}

/**
 * Wrap any async work (fetch, file upload, etc.) in the global loader.
 * @template T
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withRequestLoading(fn) {
  trackRequestStart()
  try {
    return await fn()
  } finally {
    trackRequestEnd()
  }
}

/**
 * fetch() wrapper that participates in the global loader.
 * @param {RequestInfo | URL} input
 * @param {RequestInit} [init]
 */
export function requestFetch(input, init) {
  return withRequestLoading(() => fetch(input, init))
}
