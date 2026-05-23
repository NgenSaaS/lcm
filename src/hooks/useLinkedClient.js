import { useEffect, useMemo, useState } from 'react'
import { isApiMode } from '../services/apiMode'
import * as crmApi from '../services/crmApi'
import { useAppStore } from '../store/useAppStore'
import { listClientLabel } from '../utils/listClientLabel'

/**
 * Resolve client record + display label for a CRM row (list row or full detail).
 */
export function useLinkedClient(record) {
  const storeClients = useAppStore((s) => s.clients)
  const upsertClient = useAppStore((s) => s.upsertClient)
  const [fetched, setFetched] = useState(null)

  const clientId = record?.clientId

  useEffect(() => {
    setFetched(null)
    if (!clientId) return undefined
    const inStore = storeClients.find((c) => c.id === clientId)
    if (inStore) return undefined
    if (record?.clientName) return undefined
    if (!isApiMode()) return undefined

    let cancelled = false
    crmApi
      .apiFetchClient(clientId)
      .then((row) => {
        if (!cancelled) {
          setFetched(row)
          upsertClient(row)
        }
      })
      .catch(() => {
        if (!cancelled) setFetched(null)
      })
    return () => {
      cancelled = true
    }
  }, [clientId, record?.clientName, storeClients, upsertClient])

  return useMemo(() => {
    const resolveFromStore = (id) => {
      const c = storeClients.find((x) => x.id === id) || (fetched?.id === id ? fetched : null)
      return c?.companyName || c?.clientName || '—'
    }
    const label = listClientLabel(record, resolveFromStore)
    let client =
      storeClients.find((c) => c.id === clientId) ||
      (fetched?.id === clientId ? fetched : null)
    if (!client && clientId && record?.clientName) {
      client = {
        id: clientId,
        clientName: record.clientName,
        companyName: record.clientName,
      }
    }
    return { client: client || null, label }
  }, [record, storeClients, fetched, clientId])
}
