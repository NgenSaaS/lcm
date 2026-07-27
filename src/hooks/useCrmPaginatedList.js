import { useCallback, useEffect, useRef, useState } from 'react'
import { isApiMode } from '../services/apiMode'
import { DEFAULT_LIST_PAGE_SIZE } from '../services/crmApi'

/** Soft ceiling so a hung XHR cannot leave module pages on a forever-loading shell. */
const LIST_FETCH_TIMEOUT_MS = 45_000

/**
 * Paginated CRM list with keyset cursor when the API returns nextCursor.
 * @param {(opts: { limit: number, offset: number, cursor?: string, signal?: AbortSignal }) => Promise<import('../services/crmApi').ListPage>} fetchPage
 * @param {{ enabled?: boolean, pageSize?: number }} [options]
 */
export function useCrmPaginatedList(fetchPage, options = {}) {
  const { enabled = true, pageSize = DEFAULT_LIST_PAGE_SIZE } = options
  const [items, setItems] = useState([])
  const [total, setTotal] = useState(0)
  const [nextCursor, setNextCursor] = useState(null)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(Boolean(enabled && isApiMode()))
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState(null)
  const fetchGen = useRef(0)

  const applyPage = useCallback((page, append) => {
    setTotal(page.total)
    setNextCursor(page.nextCursor || null)
    setHasMore(Boolean(page.hasMore))
    setItems((prev) => (append ? [...prev, ...page.items] : page.items))
  }, [])

  const reload = useCallback(async () => {
    if (!enabled || !isApiMode()) {
      setLoading(false)
      setError(null)
      return
    }
    const gen = ++fetchGen.current
    const ac = typeof AbortController !== 'undefined' ? new AbortController() : null
    const timer =
      ac && typeof window !== 'undefined'
        ? window.setTimeout(() => ac.abort(), LIST_FETCH_TIMEOUT_MS)
        : null
    setLoading(true)
    setError(null)
    try {
      const page = await fetchPage({
        limit: pageSize,
        offset: 0,
        signal: ac?.signal,
      })
      if (gen !== fetchGen.current) return
      applyPage(page, false)
    } catch (e) {
      if (gen !== fetchGen.current) return
      if (e?.name === 'CanceledError' || e?.code === 'ERR_CANCELED' || e?.name === 'AbortError') {
        setError(new Error('Request timed out. Retry or check that the API is running.'))
      } else {
        setError(e)
      }
      setItems([])
      setTotal(0)
      setHasMore(false)
      setNextCursor(null)
    } finally {
      if (timer) window.clearTimeout(timer)
      if (gen === fetchGen.current) setLoading(false)
    }
  }, [applyPage, enabled, fetchPage, pageSize])

  useEffect(() => {
    void reload()
    return () => {
      fetchGen.current += 1
    }
  }, [reload])

  const loadMore = useCallback(async () => {
    if (!enabled || !isApiMode() || loadingMore) return
    if (!hasMore && !nextCursor && items.length >= total) return
    setLoadingMore(true)
    setError(null)
    try {
      const page = await fetchPage({
        limit: pageSize,
        offset: nextCursor ? 0 : items.length,
        cursor: nextCursor || undefined,
      })
      applyPage(page, true)
    } catch (e) {
      setError(e)
    } finally {
      setLoadingMore(false)
    }
  }, [applyPage, enabled, fetchPage, hasMore, items.length, loadingMore, nextCursor, pageSize, total])

  const showLoadMore = hasMore || (total > 0 && items.length < total)

  return {
    items,
    total,
    loading,
    loadingMore,
    error,
    hasMore: showLoadMore,
    loadMore,
    reload,
  }
}
