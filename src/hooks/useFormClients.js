import { useCallback, useEffect, useMemo, useState } from 'react'
import { isApiMode } from '../services/apiMode'
import * as crmApi from '../services/crmApi'
import { useAppStore } from '../store/useAppStore'

const MAX_CLIENT_PAGES = 20

/**
 * Client options for create/edit forms in API mode (bootstrap only loads the first page).
 * Loads additional pages and can fetch a single client by id when missing.
 */
export function useFormClients() {
  const storeClients = useAppStore((s) => s.clients)
  const upsertClient = useAppStore((s) => s.upsertClient)
  const [extraClients, setExtraClients] = useState([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!isApiMode()) return undefined
    let cancelled = false
    setLoading(true)
    ;(async () => {
      const merged = []
      let cursor
      for (let page = 0; page < MAX_CLIENT_PAGES; page += 1) {
        const res = await crmApi.apiListClients({
          limit: crmApi.DEFAULT_LIST_PAGE_SIZE,
          offset: cursor ? 0 : 0,
          cursor: cursor || undefined,
        })
        merged.push(...(res.items || []))
        if (!res.hasMore || !res.nextCursor) break
        cursor = res.nextCursor
      }
      if (!cancelled) setExtraClients(merged)
    })()
      .catch(() => {
        if (!cancelled) setExtraClients([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const clients = useMemo(() => {
    const byId = new Map()
    for (const c of storeClients) {
      if (c?.id) byId.set(c.id, c)
    }
    for (const c of extraClients) {
      if (c?.id) byId.set(c.id, c)
    }
    return [...byId.values()]
  }, [storeClients, extraClients])

  const ensureClient = useCallback(
    async (clientId) => {
      if (!clientId) return null
      const hit = clients.find((c) => c.id === clientId)
      if (hit) return hit
      if (!isApiMode()) return null
      try {
        const row = await crmApi.apiFetchClient(clientId)
        upsertClient(row)
        setExtraClients((prev) => [row, ...prev.filter((c) => c.id !== row.id)])
        return row
      } catch {
        return null
      }
    },
    [clients, upsertClient],
  )

  return { clients, loading, ensureClient }
}
