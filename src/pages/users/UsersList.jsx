import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { createColumnHelper } from '@tanstack/react-table'
import { format, parseISO } from 'date-fns'
import { useAppStore } from '../../store/useAppStore'
import {
  USERS_JSON_STORAGE_KEY,
  getUsersJsonString,
  parseImportedUsersJson,
  replaceAllUsers,
} from '../../services/usersJsonStorage'
import { apiListUsers, DEFAULT_LIST_PAGE_SIZE } from '../../services/crmApi'
import { isApiMode } from '../../services/apiMode'
import { DataTable } from '../../components/tables/DataTable'
import { ACTION_COLUMN_META, ROW_ACTIONS_CLASS } from '../../components/tables/tableActionColumn'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Modal } from '../../components/ui/Modal'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { Badge } from '../../components/ui/Badge'
import { IconButton } from '../../components/ui/IconButton'
import { icons } from '../../components/icons/TableActionIcons'
import { useHydrated } from '../../hooks/useHydrated'
import { Skeleton } from '../../components/ui/Skeleton'
import { UserDetailView } from '../../components/detailViews/ReadableEntityDetails'
import { isClientPortalUser } from './userShared'
import { toast } from 'sonner'
import { ListExportButton } from '../../components/export/ExportModal'
import { fetchAllListRows } from '../../services/crmExport'
import { InviteTeammateButton, PendingInvitesCard } from '../../components/users/TeamInvites'
import {
  ActiveImpersonationNotice,
  ImpersonateDialog,
  canImpersonateRow,
} from '../../components/impersonation/ImpersonateAction'

const columnHelper = createColumnHelper()

function roleTone(role) {
  if (role === 'admin') return 'blue'
  if (role === 'sales') return 'green'
  if (role === 'pricing') return 'yellow'
  if (role === 'boss') return 'violet'
  if (role === 'client_portal') return 'neutral'
  return 'neutral'
}

const TAB_APP = 'app'
const TAB_CLIENT = 'client'

export function UsersList() {
  const hydrated = useHydrated()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const tab = searchParams.get('tab') === TAB_CLIENT ? TAB_CLIENT : TAB_APP

  const storeUsers = useAppStore((s) => s.users)
  const clients = useAppStore((s) => s.clients)
  const deleteUser = useAppStore((s) => s.deleteUser)
  const hydrateUsersFromJson = useAppStore((s) => s.hydrateUsersFromJson)

  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(0)
  const [loadingTab, setLoadingTab] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const fileInputRef = useRef(null)
  const [viewRow, setViewRow] = useState(null)
  const [deleteId, setDeleteId] = useState(null)
  const [impersonateRow, setImpersonateRow] = useState(null)
  const [impersonationKey, setImpersonationKey] = useState(0)
  const me = useAppStore((s) => s.auth?.user)
  const canImpersonate = isApiMode() && me?.role === 'admin' && Boolean(me?.isSuperUser) && !me?.impersonation

  function setTab(next) {
    setSearchParams(next === TAB_CLIENT ? { tab: TAB_CLIENT } : {}, { replace: true })
  }

  useEffect(() => {
    if (!hydrated || isApiMode()) return
    const filtered = (storeUsers || []).filter((u) =>
      tab === TAB_CLIENT ? isClientPortalUser(u) : !isClientPortalUser(u),
    )
    setRows(filtered)
  }, [hydrated, tab, storeUsers])

  useEffect(() => {
    if (!hydrated || !isApiMode()) return
    const mapUser = (u) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      role: u.role,
      isSuperUser: u.role === 'admin' ? Boolean(u.isSuperUser ?? u.is_super_user) : false,
      avatar_url: u.avatarUrl ?? u.avatar_url,
      clientId: u.clientId ?? u.client_id,
      createdAt: u.createdAt,
      mustChangePassword: u.mustChangePassword,
    })

    const fetchPage = (offset, append) => {
      if (append) setLoadingMore(true)
      else setLoadingTab(true)
      void apiListUsers(tab === TAB_CLIENT ? 'client' : 'app', {
        limit: DEFAULT_LIST_PAGE_SIZE,
        offset,
      })
        .then((page) => {
          setTotal(page.total)
          const mapped = (page.items || []).map(mapUser)
          setRows((prev) => (append ? [...prev, ...mapped] : mapped))
        })
        .catch((e) => {
          toast.error(e?.message || 'Could not load users')
          if (!append) setRows([])
        })
        .finally(() => {
          setLoadingTab(false)
          setLoadingMore(false)
        })
    }

    fetchPage(0, false)
  }, [hydrated, tab])

  const clientLabelById = useMemo(() => {
    const m = new Map()
    for (const c of clients || []) {
      m.set(c.id, c.companyName || c.clientName || c.email)
    }
    return m
  }, [clients])

  const columns = useMemo(() => {
    const base = [
      columnHelper.accessor('name', { header: 'Name' }),
      columnHelper.accessor('email', { header: 'Email' }),
    ]
    if (tab === TAB_CLIENT) {
      base.push(
        columnHelper.accessor('clientId', {
          header: 'CRM client',
          cell: (info) => clientLabelById.get(info.getValue()) || info.getValue() || '—',
        }),
        columnHelper.accessor('mustChangePassword', {
          header: 'Password',
          cell: (info) =>
            info.getValue() ? (
              <Badge tone="yellow">Change required</Badge>
            ) : (
              <Badge tone="green">Current</Badge>
            ),
        }),
      )
    } else {
      base.push(
        columnHelper.accessor('role', {
          header: 'Role',
          cell: (info) => {
            const row = info.row.original
            return (
              <span className="flex flex-wrap items-center gap-1">
                <Badge tone={roleTone(info.getValue())}>{info.getValue()}</Badge>
                {row.role === 'admin' && row.isSuperUser ? (
                  <Badge tone="blue">Super user</Badge>
                ) : null}
              </span>
            )
          },
        }),
      )
    }
    base.push(
      columnHelper.accessor('createdAt', {
        header: 'Created',
        cell: (info) => {
          const v = info.getValue()
          try {
            return v ? format(parseISO(v), 'PP') : '—'
          } catch {
            return v || '—'
          }
        },
      }),
      columnHelper.display({
        id: 'actions',
        header: 'Actions',
        meta: ACTION_COLUMN_META,
        cell: ({ row }) => (
          <div className={ROW_ACTIONS_CLASS}>
            <IconButton action="view" title="View" onClick={() => setViewRow(row.original)}>
              {icons.eye}
            </IconButton>
            <IconButton action="edit" title="Edit" onClick={() => navigate(`/users/${row.original.id}/edit?tab=${tab}`)}>
              {icons.pencil}
            </IconButton>
            {canImpersonate && canImpersonateRow(row.original, me) ? (
              <IconButton
                action="assign"
                title={`Impersonate ${row.original.name || row.original.email}`}
                label="Impersonate"
                data-testid={`impersonate-${row.original.id}`}
                onClick={() => setImpersonateRow(row.original)}
              >
                {icons.impersonate}
              </IconButton>
            ) : null}
            {tab === TAB_APP ? (
              <IconButton action="delete" title="Delete" onClick={() => setDeleteId(row.original.id)}>
                {icons.trash}
              </IconButton>
            ) : null}
          </div>
        ),
        enableSorting: false,
      }),
    )
    return base
  }, [navigate, tab, clientLabelById, canImpersonate, me])

  function downloadJson() {
    const json = getUsersJsonString()
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'users.json'
    a.click()
    URL.revokeObjectURL(url)
    toast.success('Downloaded users.json')
  }

  function onImportFile(ev) {
    const file = ev.target.files?.[0]
    ev.target.value = ''
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const text = String(reader.result || '')
        const imported = parseImportedUsersJson(text)
        if (!imported.length) {
          toast.error('No users in file')
          return
        }
        replaceAllUsers(imported)
        hydrateUsersFromJson()
        toast.success(`Imported ${imported.length} user(s) from JSON`)
      } catch (e) {
        toast.error(e?.message || 'Invalid JSON file')
      }
    }
    reader.readAsText(file)
  }

  if (!hydrated && !isApiMode()) {
    return (
      <div className="space-y-8">
        <div>
          <h1 className="text-2xl font-bold text-[var(--lcm-text,#0f172a)]">Users</h1>
          <p className="text-sm text-[var(--lcm-text-muted,#556174)]">Loading users…</p>
        </div>
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-96" />
      </div>
    )
  }

  const tabBtn = (id, label) => (
    <button
      type="button"
      onClick={() => setTab(id)}
      className={`rounded-none border px-4 py-2 text-sm font-semibold ${
        tab === id
          ? 'border-[var(--color-va-blue)] bg-[var(--color-va-blue-soft)] text-[var(--color-va-blue)]'
          : 'border-slate-300 text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200'
      }`}
    >
      {label}
    </button>
  )

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[var(--lcm-text,#0f172a)]">Users</h1>
          <p className="text-sm text-[var(--lcm-text-muted,#556174)]">
            {tab === TAB_APP
              ? 'Internal staff accounts (admin, sales, pricing, management).'
              : 'Client portal logins — created automatically when you add a CRM client. The e-mail is the username; a random initial password is shown once when the client is created and must be changed at first sign-in.'}
          </p>
        </div>
        {tab === TAB_APP ? (
          <div className="flex flex-wrap gap-2">
            <ListExportButton
              kind="users"
              loadAllRows={() => fetchAllListRows((opts) => apiListUsers('app', opts))}
              storeRows={(storeUsers || []).filter((u) => !isClientPortalUser(u))}
            />
            {isApiMode() ? <InviteTeammateButton /> : null}
            <Button to="/users/new" variant="primary">
              Create app user
            </Button>
          </div>
        ) : null}
      </div>

      {canImpersonate ? <ActiveImpersonationNotice refreshKey={impersonationKey} /> : null}

      {isApiMode() && tab === TAB_APP ? <PendingInvitesCard /> : null}

      <div className="flex flex-wrap gap-2">
        {tabBtn(TAB_APP, 'App users')}
        {tabBtn(TAB_CLIENT, 'Client users')}
      </div>

      <Card
        title={tab === TAB_APP ? 'App users' : 'Client users'}
        subtitle={
          isApiMode()
            ? total > rows.length
              ? `Showing ${rows.length} of ${total}`
              : `${rows.length} ${rows.length === 1 ? 'person' : 'people'}`
            : `${rows.length} user(s) — local JSON (${USERS_JSON_STORAGE_KEY})`
        }
        accent="from-indigo-600 to-slate-800"
      >
        {loadingTab ? <Skeleton className="mb-4 h-48" /> : null}
        {tab === TAB_APP ? (
          <input ref={fileInputRef} type="file" accept="application/json,.json" className="hidden" onChange={onImportFile} />
        ) : null}
        <DataTable
          columns={columns}
          data={rows}
          pageSize={8}
          toolbar={
            tab === TAB_APP ? (
              <>
                <Button type="button" variant="neutral" onClick={() => fileInputRef.current?.click()}>
                  Import users (file)
                </Button>
                <Button type="button" variant="outline" onClick={downloadJson}>
                  Export users (file)
                </Button>
              </>
            ) : null
          }
        />
        {isApiMode() && total > rows.length ? (
          <div className="mt-4 flex justify-center">
            <Button
              type="button"
              variant="outline"
              disabled={loadingMore}
              onClick={() => {
                setLoadingMore(true)
                void apiListUsers(tab === TAB_CLIENT ? 'client' : 'app', {
                  limit: DEFAULT_LIST_PAGE_SIZE,
                  offset: rows.length,
                })
                  .then((page) => {
                    setTotal(page.total)
                    setRows((prev) => [
                      ...prev,
                      ...(page.items || []).map((u) => ({
                        id: u.id,
                        email: u.email,
                        name: u.name,
                        role: u.role,
                        isSuperUser: u.role === 'admin' ? Boolean(u.isSuperUser ?? u.is_super_user) : false,
                        avatar_url: u.avatarUrl ?? u.avatar_url,
                        clientId: u.clientId ?? u.client_id,
                        createdAt: u.createdAt,
                        mustChangePassword: u.mustChangePassword,
                      })),
                    ])
                  })
                  .catch((e) => toast.error(e?.message || 'Could not load more'))
                  .finally(() => setLoadingMore(false))
              }}
            >
              {loadingMore ? 'Loading…' : `Load more (${rows.length} / ${total})`}
            </Button>
          </div>
        ) : null}
      </Card>

      <Modal open={!!viewRow} title="User details" onClose={() => setViewRow(null)} wide>
        {viewRow ? <UserDetailView user={viewRow} /> : null}
      </Modal>

      <ImpersonateDialog
        user={impersonateRow}
        onClose={() => setImpersonateRow(null)}
        onStarted={() => setImpersonationKey((k) => k + 1)}
      />

      <ConfirmDialog
        open={!!deleteId}
        title="Delete user?"
        message="They will no longer be able to sign in."
        onClose={() => setDeleteId(null)}
        onConfirm={() => {
          void (async () => {
            try {
              await deleteUser(deleteId)
              toast.success('User removed')
            } catch (e) {
              const d = e?.response?.data?.detail
              toast.error(typeof d === 'string' ? d : e?.message || 'Delete failed')
            }
            setDeleteId(null)
          })()
        }}
      />
    </div>
  )
}
