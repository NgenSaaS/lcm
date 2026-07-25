import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useAppStore } from '../store/useAppStore'
import { selectIsAuthenticated, selectIsPlatformAdmin } from '../utils/authSession'
import { apiListPlatformTenants } from '../services/crmApi'
import { Card } from '../components/ui/Card'
import { Skeleton } from '../components/ui/Skeleton'

/**
 * Platform control-plane — SaaS tenants with usage and subscription status.
 */
export function PlatformPage() {
  const isAuthed = useAppStore(selectIsAuthenticated)
  const isPlatformAdmin = useAppStore(selectIsPlatformAdmin)
  const [tenants, setTenants] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isAuthed || !isPlatformAdmin) return
    let cancelled = false
    void (async () => {
      try {
        const rows = await apiListPlatformTenants()
        if (!cancelled) setTenants(Array.isArray(rows) ? rows : [])
      } catch (e) {
        if (!cancelled) {
          const d = e?.response?.data?.detail
          setError(typeof d === 'string' ? d : e?.message || 'Failed to load tenants')
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [isAuthed, isPlatformAdmin])

  if (!isAuthed) return <Navigate to="/login" replace />
  if (!isPlatformAdmin) return <Navigate to="/" replace />

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 px-6 py-10">
      <div className="mx-auto max-w-6xl">
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
          Platform — Tenants
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          SaaS workspaces managed by LCM operators.
        </p>

        {error ? (
          <p className="mt-6 text-sm text-red-600">{error}</p>
        ) : tenants == null ? (
          <div className="mt-6 space-y-3">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : (
          <Card className="mt-6 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-3 py-3 font-medium">Slug</th>
                  <th className="px-3 py-3 font-medium">Name</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-3 py-3 font-medium">Plan</th>
                  <th className="px-3 py-3 font-medium">Sub</th>
                  <th className="px-3 py-3 font-medium">Users</th>
                  <th className="px-3 py-3 font-medium">Clients</th>
                  <th className="px-3 py-3 font-medium">Enq</th>
                  <th className="px-3 py-3 font-medium">Quotes</th>
                  <th className="px-3 py-3 font-medium">Inv</th>
                  <th className="px-3 py-3 font-medium">Ship</th>
                  <th className="px-3 py-3 font-medium">Imports</th>
                </tr>
              </thead>
              <tbody>
                {tenants.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="px-4 py-6 text-slate-500">
                      No tenants yet.
                    </td>
                  </tr>
                ) : (
                  tenants.map((t) => (
                    <tr
                      key={t.id}
                      className="border-t border-slate-200 dark:border-slate-800"
                    >
                      <td className="px-3 py-3 font-mono text-xs">{t.slug}</td>
                      <td className="px-3 py-3">{t.name}</td>
                      <td className="px-3 py-3 capitalize">{t.status}</td>
                      <td className="px-3 py-3">{t.plan || '—'}</td>
                      <td className="px-3 py-3">
                        {t.subscriptionStatus ?? t.subscription_status ?? '—'}
                      </td>
                      <td className="px-3 py-3">{t.userCount ?? t.user_count ?? '—'}</td>
                      <td className="px-3 py-3">{t.clientCount ?? t.client_count ?? '—'}</td>
                      <td className="px-3 py-3">{t.enquiryCount ?? t.enquiry_count ?? '—'}</td>
                      <td className="px-3 py-3">{t.quotationCount ?? t.quotation_count ?? '—'}</td>
                      <td className="px-3 py-3">{t.invoiceCount ?? t.invoice_count ?? '—'}</td>
                      <td className="px-3 py-3">{t.shipmentCount ?? t.shipment_count ?? '—'}</td>
                      <td className="px-3 py-3">{t.openImportJobs ?? t.open_import_jobs ?? '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </Card>
        )}
      </div>
    </div>
  )
}
