import { useEffect, useState } from 'react'
import { apiListAuditEvents } from '../../services/crmApi'
import { isApiMode } from '../../services/apiMode'
import { Card } from '../../components/ui/Card'
import { Skeleton } from '../../components/ui/Skeleton'

/** Paginated tenant audit log for Settings. */
export function SettingsAuditLog({ readOnly: _readOnly }) {
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isApiMode()) {
      setItems([])
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const data = await apiListAuditEvents({ limit: 50, offset: 0 })
        if (!cancelled) setItems(Array.isArray(data?.items) ? data.items : [])
      } catch (e) {
        if (!cancelled) {
          const d = e?.response?.data?.detail
          setError(typeof d === 'string' ? d : e?.message || 'Could not load audit events')
          setItems([])
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  if (!isApiMode()) return null

  return (
    <Card title="Audit log" subtitle="Security-sensitive actions in this workspace" accent="from-slate-600 to-slate-900">
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {items == null ? (
        <div className="space-y-2">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
        </div>
      ) : items.length === 0 ? (
        <p className="text-sm text-slate-500">No audit events yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-slate-500">
              <tr>
                <th className="py-2 pr-3 font-medium">When</th>
                <th className="py-2 pr-3 font-medium">Action</th>
                <th className="py-2 pr-3 font-medium">Actor</th>
                <th className="py-2 font-medium">Resource</th>
              </tr>
            </thead>
            <tbody>
              {items.map((row) => (
                <tr key={row.id} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-2 pr-3 whitespace-nowrap text-slate-500">
                    {row.createdAt ? new Date(row.createdAt).toLocaleString() : '—'}
                  </td>
                  <td className="py-2 pr-3 font-mono">{row.action}</td>
                  <td className="py-2 pr-3 font-mono">{row.actorUserId || '—'}</td>
                  <td className="py-2 font-mono">
                    {[row.resourceType, row.resourceId].filter(Boolean).join(' ') || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}
