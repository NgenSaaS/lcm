import { useCallback, useEffect, useState } from 'react'
import { isApiMode } from '../services/apiMode'

/**
 * When opening a list "view" modal in API mode, fetch the full record by id.
 * @param {object | null} viewRow
 * @param {(id: string) => Promise<object>} fetchById
 */
export function useDetailOnView(viewRow, fetchById) {
  const [detail, setDetail] = useState(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!viewRow?.id) {
      setDetail(null)
      return
    }
    if (!isApiMode() || !fetchById) {
      setDetail(viewRow)
      return
    }
    let cancelled = false
    setLoading(true)
    setDetail(viewRow)
    void fetchById(viewRow.id)
      .then((full) => {
        if (!cancelled) setDetail(full)
      })
      .catch(() => {
        if (!cancelled) setDetail(viewRow)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [viewRow?.id, fetchById])

  const clear = useCallback(() => setDetail(null), [])

  return { detail: detail ?? viewRow, loading, clear }
}
