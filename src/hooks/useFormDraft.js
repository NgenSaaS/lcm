import { useCallback, useEffect, useRef, useState } from 'react'
import { useAppStore } from '../store/useAppStore'

import { DEBOUNCE_MS, DRAFT_PREFIX, readDraft, storage } from '../utils/formDrafts'

export { clearAllFormDrafts, DRAFT_PREFIX } from '../utils/formDrafts'

function formatTime(ts) {
  try {
    return new Date(ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}

/**
 * Autosaves a create-form's state to this browser (per user and tenant) and offers to
 * restore it next time. Nothing is sent to the server.
 *
 * @param {string} name   form name, e.g. 'enquiry-new'
 * @param {object} form   current form state
 * @param {object} opts
 * @param {(data: object) => void} opts.onRestore  apply a saved draft
 * @param {(form: object) => boolean} [opts.isEmpty]  skip saving untouched forms
 * @param {boolean} [opts.enabled]
 */
export function useFormDraft(name, form, { onRestore, isEmpty, enabled = true } = {}) {
  const user = useAppStore((s) => s.auth.user)
  const scope = `${user?.tenantSlug || 'local'}:${user?.id || 'anon'}`
  const fullKey = `${DRAFT_PREFIX}${scope}:${name}`
  const [pending, setPending] = useState(() => (enabled ? readDraft(fullKey) : null))
  const [savedAt, setSavedAt] = useState(null)
  const timer = useRef(null)
  const paused = useRef(Boolean(pending))
  const skipNext = useRef(true)

  useEffect(() => {
    if (!enabled || paused.current) return undefined
    // The first render is the blank form; do not overwrite a stored draft with it.
    if (skipNext.current) {
      skipNext.current = false
      return undefined
    }
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      const ls = storage()
      if (!ls) return
      try {
        if (isEmpty?.(form)) {
          ls.removeItem(fullKey)
          setSavedAt(null)
          return
        }
        const now = Date.now()
        ls.setItem(fullKey, JSON.stringify({ savedAt: now, data: form }))
        setSavedAt(now)
      } catch {
        /* quota or private mode — autosave is best effort */
      }
    }, DEBOUNCE_MS)
    return () => clearTimeout(timer.current)
  }, [form, enabled, fullKey, isEmpty])

  const restore = useCallback(() => {
    if (pending?.data) onRestore?.(pending.data)
    setPending(null)
    paused.current = false
    skipNext.current = true
    setSavedAt(pending?.savedAt || null)
  }, [pending, onRestore])

  const discard = useCallback(() => {
    try {
      storage()?.removeItem(fullKey)
    } catch {
      /* ignore */
    }
    setPending(null)
    paused.current = false
    skipNext.current = true
  }, [fullKey])

  /** Call after a successful save so the draft is not offered again. */
  const clear = useCallback(() => {
    clearTimeout(timer.current)
    paused.current = true
    try {
      storage()?.removeItem(fullKey)
    } catch {
      /* ignore */
    }
    setSavedAt(null)
  }, [fullKey])

  return {
    /** A stored draft waiting for the user to restore or discard it. */
    pendingDraft: pending ? { savedAtLabel: formatTime(pending.savedAt) } : null,
    restore,
    discard,
    clear,
    statusText: savedAt ? `Draft saved on this device at ${formatTime(savedAt)}` : null,
  }
}
