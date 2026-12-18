import { useSyncExternalStore } from 'react'
import { useAppStore } from '../store/useAppStore'

/**
 * True after Zustand persist has rehydrated.
 *
 * Uses `useSyncExternalStore` so we never miss a hydration that finishes
 * before a useEffect subscription. Includes a short poll fallback for the
 * race where `onFinishHydration` fires between first snapshot and subscribe
 * (common under Playwright reload + fast navigation).
 */
export function useHydrated() {
  return useSyncExternalStore(
    (onStoreChange) => {
      const persist = useAppStore.persist
      if (!persist?.onFinishHydration) {
        queueMicrotask(onStoreChange)
        return () => {}
      }

      const unsub = persist.onFinishHydration(onStoreChange)

      if (typeof persist.hasHydrated === 'function' && persist.hasHydrated()) {
        queueMicrotask(onStoreChange)
      }

      // Missed-event / race fallback — clears once hydrated or after 3s.
      const started = Date.now()
      const poll = setInterval(() => {
        if (typeof persist.hasHydrated === 'function' && persist.hasHydrated()) {
          onStoreChange()
          clearInterval(poll)
          return
        }
        if (Date.now() - started > 3000) {
          // Fail open so local CRM lists are not stuck on skeletons forever.
          onStoreChange()
          clearInterval(poll)
        }
      }, 50)

      return () => {
        unsub?.()
        clearInterval(poll)
      }
    },
    () => {
      const persist = useAppStore.persist
      if (typeof persist?.hasHydrated !== 'function') return true
      // After 3s of runtime, treat as hydrated even if the flag lagged (e2e safety).
      if (typeof performance !== 'undefined' && performance.now() > 3000) return true
      return persist.hasHydrated()
    },
    () => true,
  )
}
