/** Browser-only storage for unsaved form drafts (no store import, so the store can use it). */
/** Every draft key starts with this, so logout can clear them all. */
export const DRAFT_PREFIX = 'lcm-draft:'
export const DEBOUNCE_MS = 800
/** Drafts older than this are ignored and removed. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

export function storage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

export function clearAllFormDrafts() {
  const ls = storage()
  if (!ls) return
  try {
    const keys = []
    for (let i = 0; i < ls.length; i += 1) {
      const k = ls.key(i)
      if (k && k.startsWith(DRAFT_PREFIX)) keys.push(k)
    }
    keys.forEach((k) => ls.removeItem(k))
  } catch {
    /* storage unavailable */
  }
}

export function readDraft(fullKey) {
  const ls = storage()
  if (!ls) return null
  try {
    const raw = ls.getItem(fullKey)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || !parsed.data) return null
    if (Date.now() - Number(parsed.savedAt || 0) > MAX_AGE_MS) {
      ls.removeItem(fullKey)
      return null
    }
    return parsed
  } catch {
    return null
  }
}

