import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '../ui/Button'

/**
 * Settings saves section by section. This lets each section with typed changes report them, so
 * one bar pinned to the bottom of the page can list what is unsaved and save or discard it all.
 * Switches that save as soon as they are flipped do not register.
 */
const Ctx = createContext(null)

export function SettingsChangesProvider({ children }) {
  const [sections, setSections] = useState({})
  const handlers = useRef({})

  const report = useCallback((id, info) => {
    setSections((prev) => {
      const cur = prev[id]
      if (cur && cur.title === info.title && cur.dirty === info.dirty && cur.order === info.order) return prev
      return { ...prev, [id]: info }
    })
  }, [])

  const unregister = useCallback((id) => {
    delete handlers.current[id]
    setSections((prev) => {
      if (!(id in prev)) return prev
      const next = { ...prev }
      delete next[id]
      return next
    })
  }, [])

  const value = useMemo(() => ({ sections, report, unregister, handlers }), [sections, report, unregister])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

/**
 * Register a section's unsaved state.
 * @param {string} id
 * @param {{ title: string, dirty: boolean, save: () => Promise<boolean>|boolean, discard: () => void, order?: number }} opts
 *   `save` resolves true when the section saved without errors.
 */
export function useSettingsSection(id, { title, dirty, save, discard, order = 0 }) {
  const ctx = useContext(Ctx)
  const report = ctx?.report
  const unregister = ctx?.unregister
  const handlers = ctx?.handlers
  // Keep the latest callbacks without re-registering on every render.
  useEffect(() => {
    if (handlers) handlers.current[id] = { save, discard }
  })
  useEffect(() => {
    report?.(id, { title, dirty: Boolean(dirty), order })
  }, [report, id, title, dirty, order])
  useEffect(() => () => unregister?.(id), [unregister, id])
}

/** The pinned bar. Hidden for people who cannot edit settings. */
export function SettingsSaveBar({ hidden = false }) {
  const ctx = useContext(Ctx)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState([])
  const dirty = useMemo(
    () =>
      Object.entries(ctx?.sections || {})
        .filter(([, s]) => s.dirty)
        .sort((a, b) => a[1].order - b[1].order),
    [ctx?.sections],
  )

  useEffect(() => {
    if (!dirty.length) return undefined
    const warn = (e) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty.length])

  if (!ctx || hidden) return null

  async function saveAll() {
    setBusy(true)
    const bad = []
    for (const [id, s] of dirty) {
      try {
        const ok = await ctx.handlers.current[id]?.save?.()
        if (ok === false) bad.push(s.title)
      } catch {
        bad.push(s.title)
      }
    }
    setFailed(bad)
    setBusy(false)
  }

  function discardAll() {
    dirty.forEach(([id]) => ctx.handlers.current[id]?.discard?.())
    setFailed([])
  }

  const names = dirty.map(([, s]) => s.title)
  return (
    <div className="lcm-sticky-actions" data-sticky-actions data-testid="settings-save-bar">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-sm" role="status" aria-live="polite">
          {names.length ? (
            <>
              <strong>Unsaved changes</strong> in {names.join(', ')}.
              {failed.length ? (
                <span className="ml-1 text-[var(--lcm-danger)]">Could not save: {failed.join(', ')}.</span>
              ) : null}
            </>
          ) : (
            <span className="text-[var(--lcm-text-muted)]">
              All changes saved. Switches save as soon as you change them.
            </span>
          )}
        </p>
        {names.length ? (
          <>
            <Button type="button" variant="primary" disabled={busy} onClick={() => void saveAll()}>
              {busy ? 'Saving…' : names.length === 1 ? 'Save changes' : `Save all ${names.length}`}
            </Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={discardAll}>
              Discard
            </Button>
          </>
        ) : null}
      </div>
    </div>
  )
}
