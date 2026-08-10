import { useCallback, useEffect, useState } from 'react'
import { hydrateLocationOverridesFromApi } from '../services/locationRegistry'
import { isApiMode } from '../services/apiMode'

/**
 * Bumps version so components re-read merged location data (JSON + local + server).
 */
export function useLocationRegistry() {
  const [version, setVersion] = useState(0)
  const refresh = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    if (!isApiMode()) return
    let cancelled = false
    void (async () => {
      await hydrateLocationOverridesFromApi()
      if (!cancelled) setVersion((v) => v + 1)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  return { refresh, version }
}
