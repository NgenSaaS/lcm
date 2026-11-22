import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import {
  apiGetAccountingSettings,
  apiPutAccountingSettings,
  apiGetAccountingHealth,
  apiGetAccountingOutbox,
  apiRetryAccountingOutbox,
  apiStartQuickBooksOAuth,
  apiStartZohoOAuth,
  apiStartXeroOAuth,
  apiDisconnectQuickBooks,
  apiDisconnectZoho,
  apiDisconnectXero,
  apiExportInvoicesGlCsv,
} from '../../services/crmApi'
import { isApiMode } from '../../services/apiMode'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { Skeleton } from '../../components/ui/Skeleton'
import { toast } from 'sonner'
import { apiClient } from '../../services/apiClient'
import { TallyAgentPanel } from './TallyAgentPanel'

/** Plain names for the stored provider codes (values unchanged). */
const PROVIDER_LABELS = {
  none: 'None',
  fake: 'Test (no real sending)',
  quickbooks: 'QuickBooks',
  zoho_books: 'Zoho Books',
  xero: 'Xero',
  tally_prime: 'TallyPrime (file export)',
  tally_agent: 'TallyPrime (Windows agent)',
}

/** Plain names for the stored send modes (values unchanged). */
const SYNC_MODE_LABELS = {
  on_paid: 'When the invoice is paid',
  on_issued: 'As soon as the invoice is issued',
  manual: 'Only when I press Send',
}

export function AccountingSyncSettingsPage() {
  const [params] = useSearchParams()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [health, setHealth] = useState(null)
  const [outbox, setOutbox] = useState([])
  const [form, setForm] = useState({
    provider: 'none',
    enabled: false,
    syncMode: 'on_paid',
    realmId: '',
    orgId: '',
    dataCenter: 'in',
    salesAccount: 'Sales',
    arAccount: 'Accounts Receivable',
    bankAccount: 'Undeposited Funds',
    defaultTaxType: '',
    blockSyncedEdits: true,
    accessTokenConfigured: false,
    refreshTokenConfigured: false,
    lastSyncAt: null,
    lastSyncStatus: null,
    lastSyncError: null,
    providers: [],
    syncModes: [],
  })

  async function reload() {
    const data = await apiGetAccountingSettings()
    setForm((f) => ({
      ...f,
      provider: data.provider || 'none',
      enabled: Boolean(data.enabled),
      syncMode: data.syncMode || 'on_paid',
      realmId: data.realmId || '',
      orgId: data.orgId || '',
      dataCenter: data.dataCenter || 'in',
      salesAccount: data.accountMappings?.salesAccount || 'Sales',
      arAccount: data.accountMappings?.arAccount || 'Accounts Receivable',
      bankAccount: data.accountMappings?.bankAccount || 'Undeposited Funds',
      defaultTaxType: data.accountMappings?.defaultTaxType || '',
      blockSyncedEdits: data.blockSyncedEdits !== false,
      accessTokenConfigured: Boolean(data.accessTokenConfigured),
      refreshTokenConfigured: Boolean(data.refreshTokenConfigured),
      lastSyncAt: data.lastSyncAt,
      lastSyncStatus: data.lastSyncStatus,
      lastSyncError: data.lastSyncError,
      providers: data.providers || [],
      syncModes: data.syncModes || [],
    }))
    try {
      setHealth(await apiGetAccountingHealth())
    } catch {
      setHealth(null)
    }
    try {
      const ob = await apiGetAccountingOutbox({ limit: 30 })
      setOutbox(Array.isArray(ob?.items) ? ob.items : [])
    } catch {
      setOutbox([])
    }
  }

  useEffect(() => {
    if (!isApiMode()) {
      setLoading(false)
      return
    }
    void (async () => {
      try {
        await reload()
        if (params.get('connected')) {
          toast.success(`Connected: ${params.get('connected')}`)
        }
      } catch (e) {
        toast.error(e?.response?.data?.detail || 'Could not load accounting settings')
      } finally {
        setLoading(false)
      }
    })()
  }, [params])

  if (!isApiMode()) {
    return <p className="text-sm text-slate-500">Not available in the offline demo.</p>
  }
  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }

  async function save() {
    setSaving(true)
    try {
      await apiPutAccountingSettings({
        provider: form.provider,
        enabled: form.enabled,
        syncMode: form.syncMode,
        realmId: form.realmId || null,
        orgId: form.orgId || null,
        dataCenter: form.dataCenter,
        blockSyncedEdits: form.blockSyncedEdits,
        accountMappings: {
          salesAccount: form.salesAccount,
          arAccount: form.arAccount,
          bankAccount: form.bankAccount,
          defaultTaxType: form.defaultTaxType || undefined,
        },
      })
      toast.success('Accounting settings saved')
      await reload()
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs text-slate-500">
          <Link to="/invoices" className="text-[var(--lcm-primary)] hover:underline">
            Invoices
          </Link>
        </p>
        <h1 className="mt-1 text-xl font-bold text-slate-900 dark:text-white">Accounting connection</h1>
        <p className="mt-1 text-sm text-slate-500">
          Send invoices to QuickBooks, Zoho Books, Xero or TallyPrime. You can always download a CSV file for your accountant instead.
        </p>
      </div>

      <Card title="Connection" subtitle="Your accounting software, and when invoices are sent to it" accent="from-slate-700 to-emerald-900">
        <div className="space-y-3 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
            />
            Enabled
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-500">Provider</span>
            <Select
              value={form.provider}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  provider: e.target.value,
                  // Tally agent starts safest: only invoices someone sends on purpose.
                  syncMode: e.target.value === 'tally_agent' && f.provider !== 'tally_agent' ? 'manual' : f.syncMode,
                }))
              }
            >
              {(form.providers.length
                ? form.providers
                : ['none', 'fake', 'quickbooks', 'zoho_books', 'xero', 'tally_prime', 'tally_agent']
              ).map((p) => (
                <option key={p} value={p}>
                  {PROVIDER_LABELS[p] || p}
                </option>
              ))}
            </Select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-500">When to send invoices</span>
            <Select
              value={form.syncMode}
              onChange={(e) => setForm((f) => ({ ...f, syncMode: e.target.value }))}
            >
              {(form.syncModes.length ? form.syncModes : ['on_paid', 'on_issued', 'manual']).map((m) => (
                <option key={m} value={m}>
                  {SYNC_MODE_LABELS[m] || m}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.blockSyncedEdits}
              onChange={(e) => setForm((f) => ({ ...f, blockSyncedEdits: e.target.checked }))}
            />
            Lock invoices once sent (to change one, cancel it and issue a new one)
          </label>
          <div className="rounded border border-slate-200 p-3 text-xs dark:border-slate-700">
            <div>
              Status:{' '}
              {health?.ok ? (
                <span className="text-emerald-600">working</span>
              ) : (
                <span className="text-amber-600">{health?.detail || 'not checked yet'}</span>
              )}
            </div>
            <div>Last sent: {form.lastSyncAt || 'never'} ({form.lastSyncStatus || '—'})</div>
            {form.lastSyncError ? <div className="text-rose-600">{form.lastSyncError}</div> : null}
            <div>
              Sign-in:{' '}
              {form.accessTokenConfigured ? 'connected' : 'not connected yet'}
              {form.refreshTokenConfigured ? ' · stays signed in' : ''}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => void save()} disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={async () => {
                try {
                  const blob = await apiExportInvoicesGlCsv()
                  const url = URL.createObjectURL(blob)
                  const a = document.createElement('a')
                  a.href = url
                  a.download = 'invoices-gl.csv'
                  a.click()
                  URL.revokeObjectURL(url)
                  toast.success('Accounting CSV downloaded')
                } catch (e) {
                  toast.error(e?.message || 'Could not download the CSV')
                }
              }}
            >
              Download CSV for your accountant
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={async () => {
                try {
                  const { data } = await apiClient.get('/api/integrations/accounting/tally/export.zip', {
                    responseType: 'blob',
                  })
                  const url = URL.createObjectURL(data)
                  const a = document.createElement('a')
                  a.href = url
                  a.download = 'tally-export.zip'
                  a.click()
                  URL.revokeObjectURL(url)
                } catch (e) {
                  toast.error(e?.response?.data?.detail || 'Tally export failed')
                }
              }}
            >
              Tally file (XML, zipped)
            </Button>
          </div>
        </div>
      </Card>

      <TallyAgentPanel />

      <Card title="Connect your accounting software" subtitle="Sign in to QuickBooks, Zoho or Xero to allow sending" accent="from-blue-800 to-slate-800">
        <div className="flex flex-wrap gap-2 text-sm">
          <Button
            type="button"
            onClick={async () => {
              try {
                const data = await apiStartQuickBooksOAuth()
                if (data?.url) window.location.href = data.url
              } catch (e) {
                toast.error(e?.response?.data?.detail || 'QBO OAuth not configured')
              }
            }}
          >
            Connect QuickBooks
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={async () => {
              try {
                await apiDisconnectQuickBooks()
                toast.success('QuickBooks disconnected')
                await reload()
              } catch (e) {
                toast.error(e?.response?.data?.detail || 'Disconnect failed')
              }
            }}
          >
            Disconnect QBO
          </Button>
          <label className="flex items-center gap-2 text-xs">
            Zoho DC
            <Select
              value={form.dataCenter}
              onChange={(e) => setForm((f) => ({ ...f, dataCenter: e.target.value }))}
            >
              <option value="in">in</option>
              <option value="com">com</option>
              <option value="eu">eu</option>
            </Select>
          </label>
          <Button
            type="button"
            onClick={async () => {
              try {
                const data = await apiStartZohoOAuth(form.dataCenter)
                if (data?.url) window.location.href = data.url
              } catch (e) {
                toast.error(e?.response?.data?.detail || 'Zoho OAuth not configured')
              }
            }}
          >
            Connect Zoho Books
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={async () => {
              try {
                await apiDisconnectZoho()
                toast.success('Zoho disconnected')
                await reload()
              } catch (e) {
                toast.error(e?.response?.data?.detail || 'Disconnect failed')
              }
            }}
          >
            Disconnect Zoho
          </Button>
          <Button
            type="button"
            onClick={async () => {
              try {
                const data = await apiStartXeroOAuth()
                if (data?.url) window.location.href = data.url
              } catch (e) {
                toast.error(e?.response?.data?.detail || 'Xero OAuth not configured')
              }
            }}
          >
            Connect Xero
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={async () => {
              try {
                await apiDisconnectXero()
                toast.success('Xero disconnected')
                await reload()
              } catch (e) {
                toast.error(e?.response?.data?.detail || 'Disconnect failed')
              }
            }}
          >
            Disconnect Xero
          </Button>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <label className="block text-xs">
            QBO realmId
            <Input
              value={form.realmId}
              onChange={(e) => setForm((f) => ({ ...f, realmId: e.target.value }))}
            />
          </label>
          <label className="block text-xs">
            Zoho / Xero orgId (Xero tenantId)
            <Input
              value={form.orgId}
              onChange={(e) => setForm((f) => ({ ...f, orgId: e.target.value }))}
            />
          </label>
        </div>
      </Card>

      <Card title="Account matching" subtitle="Which ledger account and tax type each charge goes to in Tally or Xero">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 text-sm">
          {['salesAccount', 'arAccount', 'bankAccount', 'defaultTaxType'].map((key) => (
            <label key={key} className="block text-xs">
              {key}
              <Input
                value={form[key]}
                onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                placeholder={key === 'defaultTaxType' ? 'e.g. OUTPUT2 / NONE' : undefined}
              />
            </label>
          ))}
        </div>
      </Card>

      <Card title="Outbox / dead letter" subtitle="Retry failed jobs">
        <div className="overflow-x-auto text-xs">
          <table className="min-w-full">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="p-1">Event</th>
                <th className="p-1">Status</th>
                <th className="p-1">Attempts</th>
                <th className="p-1">Error</th>
                <th className="p-1" />
              </tr>
            </thead>
            <tbody>
              {outbox.map((row) => (
                <tr key={row.id} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="p-1">{row.event}</td>
                  <td className="p-1">{row.status}</td>
                  <td className="p-1">{row.attempts}</td>
                  <td className="p-1 max-w-xs truncate">{row.lastError || '—'}</td>
                  <td className="p-1">
                    {row.status === 'dead' || row.status === 'pending' ? (
                      <button
                        type="button"
                        className="text-[var(--lcm-primary)] underline"
                        onClick={async () => {
                          try {
                            await apiRetryAccountingOutbox(row.id)
                            toast.success('Re-queued')
                            await reload()
                          } catch (e) {
                            toast.error(e?.response?.data?.detail || 'Retry failed')
                          }
                        }}
                      >
                        Retry
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!outbox.length ? <p className="p-2 text-slate-500">No outbox rows.</p> : null}
        </div>
      </Card>
    </div>
  )
}
