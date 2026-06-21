/**
 * Idle session timeout — industry-standard CRM defaults (30 min idle, 2 min warning).
 * Override at build time with VITE_SESSION_IDLE_MINUTES / VITE_SESSION_IDLE_WARN_MINUTES.
 */

export const LAST_ACTIVITY_STORAGE_KEY = 'crm:lastActivityAt'

const DEFAULT_IDLE_MINUTES = 30
const DEFAULT_WARN_MINUTES = 2
const MIN_IDLE_MINUTES = 5
const MAX_IDLE_MINUTES = 480
const MIN_WARN_MINUTES = 1
const MAX_WARN_MINUTES = 15

function parsePositiveInt(raw, fallback) {
  const n = Number.parseInt(String(raw ?? ''), 10)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n))
}

/** @returns {{ idleMs: number, warnMs: number, idleMinutes: number, warnMinutes: number }} */
export function getSessionIdleConfig() {
  const idleMinutes = clamp(
    parsePositiveInt(import.meta.env.VITE_SESSION_IDLE_MINUTES, DEFAULT_IDLE_MINUTES),
    MIN_IDLE_MINUTES,
    MAX_IDLE_MINUTES,
  )
  let warnMinutes = clamp(
    parsePositiveInt(import.meta.env.VITE_SESSION_IDLE_WARN_MINUTES, DEFAULT_WARN_MINUTES),
    MIN_WARN_MINUTES,
    MAX_WARN_MINUTES,
  )
  if (warnMinutes >= idleMinutes) {
    warnMinutes = Math.max(MIN_WARN_MINUTES, Math.min(idleMinutes - 1, DEFAULT_WARN_MINUTES))
  }
  return {
    idleMinutes,
    warnMinutes,
    idleMs: idleMinutes * 60_000,
    warnMs: warnMinutes * 60_000,
  }
}

export function readLastActivityAt() {
  if (typeof localStorage === 'undefined') return Date.now()
  const raw = localStorage.getItem(LAST_ACTIVITY_STORAGE_KEY)
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : Date.now()
}

export function writeLastActivityAt(ts = Date.now()) {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(LAST_ACTIVITY_STORAGE_KEY, String(ts))
}

export function clearLastActivityAt() {
  if (typeof localStorage === 'undefined') return
  localStorage.removeItem(LAST_ACTIVITY_STORAGE_KEY)
}

/** @returns {number} Whole seconds remaining before idle logout (0 if expired). */
export function secondsUntilIdleLogout(lastActivityAt, now = Date.now(), config = getSessionIdleConfig()) {
  const remainingMs = lastActivityAt + config.idleMs - now
  if (remainingMs <= 0) return 0
  return Math.ceil(remainingMs / 1000)
}

export function shouldShowIdleWarning(lastActivityAt, now = Date.now(), config = getSessionIdleConfig()) {
  const remainingMs = lastActivityAt + config.idleMs - now
  return remainingMs > 0 && remainingMs <= config.warnMs
}

export function isIdleExpired(lastActivityAt, now = Date.now(), config = getSessionIdleConfig()) {
  return now - lastActivityAt >= config.idleMs
}
