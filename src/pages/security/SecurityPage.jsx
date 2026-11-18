import { useCallback, useEffect, useMemo, useState } from 'react'
import { createColumnHelper } from '@tanstack/react-table'
import { apiClient } from '../../services/apiClient'
import { apiListAuthSessions } from '../../services/crmApi'
import { isApiMode } from '../../services/apiMode'
import { useCrmPaginatedList } from '../../hooks/useCrmPaginatedList'
import { DataTable } from '../../components/tables/DataTable'
import { ListPageBody } from '../../components/tables/ListPageBody'
import { ACTION_COLUMN_META, ROW_ACTIONS_CLASS } from '../../components/tables/tableActionColumn'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { IconButton } from '../../components/ui/IconButton'
import { icons } from '../../components/icons/TableActionIcons'
import { useIsSuperUser } from '../../hooks/useIsSuperUser'
import { useEffectiveRole } from '../../hooks/useEffectiveRole'
import { canEditSettings } from '../../utils/permissions'
import { toast } from 'sonner'

const columnHelper = createColumnHelper()

export function SecurityPage() {
  const role = useEffectiveRole()
  const isSuperUser = useIsSuperUser()
  const canEdit = canEditSettings(role, isSuperUser)

  const [mfaEnabled, setMfaEnabled] = useState(false)
  const [enroll, setEnroll] = useState(null)
  const [code, setCode] = useState('')

  const fetchSessions = useCallback((opts) => apiListAuthSessions(opts), [])
  const {
    items: sessions,
    total: sessionsTotal,
    loading,
    loadingMore,
    hasMore,
    loadMore,
    reload: reloadSessions,
    error,
  } = useCrmPaginatedList(fetchSessions, { enabled: isApiMode() })

  const refreshMfa = useCallback(async () => {
    if (!isApiMode()) {
      setMfaEnabled(false)
      return
    }
    try {
      const { data: st } = await apiClient.get('/api/auth/mfa/status')
      setMfaEnabled(Boolean(st?.enabled))
    } catch {
      setMfaEnabled(false)
    }
  }, [])

  useEffect(() => {
    void refreshMfa()
  }, [refreshMfa])

  const columns = useMemo(
    () => [
      columnHelper.accessor((r) => r.ip || '—', {
        id: 'ip',
        header: 'IP',
        cell: (info) => <span className="font-mono text-xs">{info.getValue()}</span>,
      }),
      columnHelper.accessor((r) => r.userAgent || '—', {
        id: 'ua',
        header: 'User agent',
        cell: (info) => (
          <span className="line-clamp-2 max-w-md text-xs text-slate-600 dark:text-slate-300">
            {info.getValue()}
          </span>
        ),
      }),
      columnHelper.accessor((r) => r.createdAt, {
        id: 'createdAt',
        header: 'Created',
        cell: (info) => {
          const v = info.getValue()
          return (
            <span className="whitespace-nowrap text-xs text-slate-500">
              {v ? new Date(v).toLocaleString() : '—'}
            </span>
          )
        },
      }),
      columnHelper.display({
        id: 'actions',
        header: 'Actions',
        meta: ACTION_COLUMN_META,
        cell: ({ row }) =>
          canEdit ? (
            <div className={ROW_ACTIONS_CLASS}>
              <IconButton
                label="Revoke session"
                tone="danger"
                onClick={() => {
                  void (async () => {
                    try {
                      await apiClient.delete(`/api/auth/sessions/${row.original.id}`)
                      toast.success('Session revoked')
                      await reloadSessions()
                    } catch (e) {
                      toast.error(e?.response?.data?.detail || 'Revoke failed')
                    }
                  })()
                }}
              >
                {icons.trash}
              </IconButton>
            </div>
          ) : (
            <span className="text-xs text-slate-400">—</span>
          ),
      }),
    ],
    [canEdit, reloadSessions],
  )

  if (!isApiMode()) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Security</h1>
        <p className="text-sm text-slate-500">Security settings are not available in the offline demo.</p>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-[var(--lcm-text,#0f172a)]">Security</h1>
        <p className="text-sm text-[var(--lcm-text-muted,#556174)]">
          MFA for your account and active sessions in this workspace.
        </p>
      </div>

      <Card title="Multi-factor authentication" subtitle="Protect your login with a TOTP authenticator" accent="from-slate-700 to-slate-900">
        <div className="space-y-4 text-sm">
          <p>
            Status:{' '}
            <span className="font-semibold">{mfaEnabled ? 'Enabled' : 'Disabled'}</span>
          </p>
          {canEdit && !mfaEnabled ? (
            <div className="space-y-2">
              {!enroll ? (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    void (async () => {
                      try {
                        const { data } = await apiClient.post('/api/auth/mfa/enroll')
                        setEnroll(data)
                      } catch (e) {
                        toast.error(e?.response?.data?.detail || 'Enroll failed')
                      }
                    })()
                  }}
                >
                  Set up MFA
                </Button>
              ) : (
                <div className="space-y-2">
                  <p className="break-all text-xs text-slate-500">Secret: {enroll.secret}</p>
                  <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="6-digit code" />
                  <Button
                    type="button"
                    variant="primary"
                    onClick={() => {
                      void (async () => {
                        try {
                          await apiClient.post('/api/auth/mfa/confirm', { code })
                          toast.success('MFA enabled')
                          setEnroll(null)
                          setCode('')
                          await refreshMfa()
                        } catch (e) {
                          toast.error(e?.response?.data?.detail || 'Confirm failed')
                        }
                      })()
                    }}
                  >
                    Confirm MFA
                  </Button>
                </div>
              )}
            </div>
          ) : null}
          {canEdit && mfaEnabled ? (
            <div className="flex flex-wrap items-end gap-2">
              <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code to disable" />
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  void (async () => {
                    try {
                      await apiClient.post('/api/auth/mfa/disable', { code })
                      toast.success('MFA disabled')
                      setCode('')
                      await refreshMfa()
                    } catch (e) {
                      toast.error(e?.response?.data?.detail || 'Disable failed')
                    }
                  })()
                }}
              >
                Disable MFA
              </Button>
            </div>
          ) : null}
        </div>
      </Card>

      <Card
        title="Active sessions"
        subtitle={
          hasMore || sessionsTotal > sessions.length
            ? `Showing ${sessions.length} of ${sessionsTotal} (newest first)`
            : 'Sort, search, filter, paginate'
        }
        accent="from-slate-600 to-slate-800"
      >
        <ListPageBody
          loading={loading}
          error={error}
          onRetry={reloadSessions}
          loadingSubtitle="Loading sessions…"
        >
          <DataTable columns={columns} data={sessions} paginate={false} />
          {hasMore ? (
            <div className="mt-4 flex justify-center">
              <Button type="button" variant="outline" disabled={loadingMore} onClick={() => void loadMore()}>
                {loadingMore ? 'Loading…' : `Load more (${sessions.length} / ${sessionsTotal})`}
              </Button>
            </div>
          ) : null}
        </ListPageBody>
      </Card>
    </div>
  )
}
