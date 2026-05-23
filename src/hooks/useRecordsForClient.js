import { useEffect, useState } from 'react'
import { isApiMode } from '../services/apiMode'
import * as crmApi from '../services/crmApi'
import { useAppStore } from '../store/useAppStore'

/**
 * Enquiries or quotations scoped to the selected client (API fetch vs local store filter).
 * @param {'enquiries' | 'quotations'} kind
 */
export function useRecordsForClient(clientId, kind) {
  const storeEnquiries = useAppStore((s) => s.enquiries)
  const storeQuotations = useAppStore((s) => s.quotations)
  const storeItems = kind === 'enquiries' ? storeEnquiries : storeQuotations

  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!clientId) {
      setItems([])
      setLoading(false)
      return undefined
    }

    if (!isApiMode()) {
      setItems(storeItems.filter((r) => r.clientId === clientId))
      return undefined
    }

    let cancelled = false
    setLoading(true)
    const load =
      kind === 'enquiries'
        ? crmApi.apiListEnquiries({ clientId, limit: 500, offset: 0 })
        : crmApi.apiListQuotations({ clientId, limit: 500, offset: 0 })

    load
      .then((page) => {
        if (!cancelled) setItems(page.items || [])
      })
      .catch(() => {
        if (!cancelled) setItems([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [clientId, kind, storeItems])

  return { items, loading }
}
