import { useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate } from 'react-router'
import { createColumnHelper } from '@tanstack/react-table'
import { format, parseISO } from 'date-fns'
import { toast } from 'sonner'
import { apiClient } from '../services/apiClient'
import { useAppStore } from '../store/useAppStore'
import {
  selectIsAuthenticated,
  selectIsPlatformAdmin,
  selectIsPrimaryPlatformAdmin,
} from '../utils/authSession'
import { PlatformWorkspaceCard } from './platform/PlatformWorkspaceCard'
import {
  apiCreatePlatformTenant,
  apiCreatePlatformTenantAdmin,
  apiExportPlatformTenant,
  apiListPlatformModules,
  apiListPlatformTenantAdmins,
  apiListPlatformTenants,
  apiSetPlatformAdminAccess,
  apiUpdatePlatformTenant,
  apiListAuditRequests,
  apiApproveAuditRequest,
  apiRejectAuditRequest,
  apiListContactInquiries,
  apiPatchContactInquiry,
} from '../services/crmApi'
import { DataTable } from '../components/tables/DataTable'
import { ListPageBody } from '../components/tables/ListPageBody'
import { ACTION_COLUMN_META, ROW_ACTIONS_CLASS } from '../components/tables/tableActionColumn'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { IconButton } from '../components/ui/IconButton'
import { Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { Select } from '../components/ui/Select'
import { Skeleton } from '../components/ui/Skeleton'
import { icons } from '../components/icons/TableActionIcons'
import { useHydrated } from '../hooks/useHydrated'
import { useCrmPaginatedList } from '../hooks/useCrmPaginatedList'
import { isApiMode } from '../services/apiMode'
import {
  cascadeHint,
  defaultModulesMap,
  resolveModuleCascade,
} from '../utils/tenantModules'

const columnHelper = createColumnHelper()

const EMPTY_TENANT = {
  slug: '',
  name: '',
  adminEmail: '',
  adminName: '',
  adminPassword: '',
  plan: 'growth',
  mode: 'production',
  trialDays: '',
  modules: null,
}

function errorMessage(error, fallback) {
  const detail = error?.response?.data?.detail
  return typeof detail === 'string' ? detail : error?.message || fallback
}

function Field({ label, children, hint }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
        {label}
      </span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-slate-500">{hint}</span> : null}
    </label>
  )
}

function ModuleChecklist({ catalog, value, onChange }) {
  const toggleable = (catalog || []).filter((m) => !m.alwaysOn)
  if (!toggleable.length) return null
  return (
    <div className="space-y-3 border border-[var(--lcm-border,#e2e8f0)] bg-[var(--lcm-table-header,#f8fafc)] p-4 dark:border-slate-700 dark:bg-slate-900/40">
      <div className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--lcm-primary,#2563eb)]">
        Modules
      </div>
      <p className="text-xs leading-relaxed text-[var(--lcm-text-muted,#64748b)]">
        Disabling a module hides it for this tenant but keeps all existing data. Dependents are
        turned off automatically; enabling a module turns prerequisites back on.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {toggleable.map((mod) => {
          const checked = value?.[mod.code] !== false
          return (
            <label
              key={mod.code}
              className={`flex cursor-pointer items-start gap-2.5 border p-2.5 transition ${
                checked
                  ? 'border-[var(--lcm-primary,#2563eb)]/40 bg-[var(--lcm-surface,#fff)]'
                  : 'border-[var(--lcm-border,#e2e8f0)] bg-transparent opacity-80'
              } dark:border-slate-600`}
              title={cascadeHint(mod.code, !checked, catalog)}
            >
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 accent-[var(--lcm-primary,#2563eb)]"
                checked={checked}
                onChange={(e) => {
                  const flipped = { [mod.code]: e.target.checked }
                  const nextDesired = { ...(value || {}), ...flipped }
                  onChange(resolveModuleCascade(nextDesired, catalog, flipped))
                }}
              />
              <span>
                <span className="block text-sm font-semibold text-[var(--lcm-text,#0f172a)] dark:text-slate-100">
                  {mod.label}
                </span>
                {mod.description ? (
                  <span className="mt-0.5 block text-xs leading-snug text-[var(--lcm-text-muted,#64748b)]">
                    {mod.description}
                  </span>
                ) : null}
              </span>
            </label>
          )
        })}
      </div>
    </div>
  )
}

function ModuleSummary({ modules, catalog }) {
  const map = modules || {}
  const toggleable = (catalog || []).filter((m) => !m.alwaysOn)
  if (!toggleable.length) return null
  const enabled = toggleable.filter((m) => map[m.code] !== false)
  const disabled = toggleable.filter((m) => map[m.code] === false)
  return (
    <>
      <dt className="text-slate-500">Modules on</dt>
      <dd>{enabled.map((m) => m.label).join(', ') || '—'}</dd>
      <dt className="text-slate-500">Modules off</dt>
      <dd>{disabled.map((m) => m.label).join(', ') || 'None'}</dd>
    </>
  )
}

function Credentials({ result }) {
  if (!result) return null
  const email = result.adminEmail || result.email
  const password = result.adminPassword || result.password
  return (
    <div className="mt-4 border border-amber-300 bg-amber-50 p-4 text-sm dark:border-amber-800 dark:bg-amber-950/30">
      <p className="font-semibold text-amber-900 dark:text-amber-200">
        {result.emailSent
          ? `We e-mailed ${email} a link to set their own password.`
          : password
            ? 'Save these one-time credentials now'
            : 'Send the admin their set-password link'}
      </p>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-slate-500">Email</dt>
        <dd className="font-mono select-all">{email}</dd>
        {password ? (
          <>
            <dt className="text-slate-500">Password</dt>
            <dd className="font-mono select-all">{password}</dd>
          </>
        ) : null}
        {result.setupUrl && !result.emailSent ? (
          <>
            <dt className="text-slate-500">Set-password link</dt>
            <dd className="break-all font-mono select-all">{result.setupUrl}</dd>
          </>
        ) : null}
      </dl>
    </div>
  )
}

/**
 * Platform control-plane — create and manage all SaaS workspaces.
 */
export function PlatformPage() {
  const hydrated = useHydrated()
  const isAuthed = useAppStore(selectIsAuthenticated)
  const isPlatformAdmin = useAppStore(selectIsPlatformAdmin)
  const isPrimaryPlatformAdmin = useAppStore(selectIsPrimaryPlatformAdmin)
  const listEnabled = Boolean(isAuthed && isPlatformAdmin && (isApiMode() || hydrated))
  const fetchTenants = useCallback((opts) => apiListPlatformTenants(opts), [])
  const {
    items: tenants,
    total: tenantsTotal,
    loading,
    loadingMore,
    hasMore,
    loadMore,
    reload: reloadTenants,
    error: listError,
  } = useCrmPaginatedList(fetchTenants, { enabled: listEnabled })
  const [busy, setBusy] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [createForm, setCreateForm] = useState(EMPTY_TENANT)
  const [editTenant, setEditTenant] = useState(null)
  const [adminTenant, setAdminTenant] = useState(null)
  const [adminForm, setAdminForm] = useState({ email: '', name: '', password: '' })
  const [credentials, setCredentials] = useState(null)
  const [admins, setAdmins] = useState(null)
  const [viewTenant, setViewTenant] = useState(null)
  const [moduleCatalog, setModuleCatalog] = useState([])
  const [auditRequests, setAuditRequests] = useState([])
  const [contactInquiries, setContactInquiries] = useState([])

  const refreshModules = useCallback(async () => {
    if (!isAuthed || !isPlatformAdmin) return
    try {
      const catalog = await apiListPlatformModules()
      setModuleCatalog(Array.isArray(catalog?.modules) ? catalog.modules : [])
    } catch {
      setModuleCatalog([])
    }
  }, [isAuthed, isPlatformAdmin])

  const refreshAuditRequests = useCallback(async () => {
    if (!isAuthed || !isPlatformAdmin) return
    try {
      const rows = await apiListAuditRequests()
      setAuditRequests(Array.isArray(rows) ? rows : [])
    } catch {
      setAuditRequests([])
    }
  }, [isAuthed, isPlatformAdmin])

  const refreshContactInquiries = useCallback(async () => {
    if (!isAuthed || !isPlatformAdmin) return
    try {
      const rows = await apiListContactInquiries('pending')
      setContactInquiries(Array.isArray(rows) ? rows : [])
    } catch {
      setContactInquiries([])
    }
  }, [isAuthed, isPlatformAdmin])

  const refresh = useCallback(async () => {
    await Promise.all([
      reloadTenants(),
      refreshModules(),
      refreshAuditRequests(),
      refreshContactInquiries(),
    ])
  }, [reloadTenants, refreshModules, refreshAuditRequests, refreshContactInquiries])

  useEffect(() => {
    if (!listEnabled) return
    void refreshModules()
    void refreshAuditRequests()
    void refreshContactInquiries()
  }, [listEnabled, refreshModules, refreshAuditRequests, refreshContactInquiries])

  const allModulesOn = useMemo(
    () => defaultModulesMap(moduleCatalog.filter((m) => !m.alwaysOn).map((m) => m.code), true),
    [moduleCatalog],
  )

  async function createTenant(event) {
    event.preventDefault()
    setBusy(true)
    try {
      const modules = resolveModuleCascade(createForm.modules || allModulesOn, moduleCatalog)
      const result = await apiCreatePlatformTenant({
        ...createForm,
        adminPassword: createForm.adminPassword || undefined,
        trialDays: createForm.trialDays ? Number(createForm.trialDays) : undefined,
        modules,
      })
      setCredentials(result)
      setCreateForm({ ...EMPTY_TENANT, modules: allModulesOn })
      await refresh()
      toast.success(`Tenant ${result.tenant?.name || 'created'} is active`)
    } catch (e) {
      toast.error(errorMessage(e, 'Failed to create tenant'))
    } finally {
      setBusy(false)
    }
  }

  async function saveTenant(event) {
    event.preventDefault()
    if (!editTenant) return
    setBusy(true)
    try {
      const modules = resolveModuleCascade(editTenant.modules || allModulesOn, moduleCatalog)
      await apiUpdatePlatformTenant(editTenant.id, {
        name: editTenant.name,
        status: editTenant.status,
        plan: editTenant.plan || null,
        modules,
      })
      setEditTenant(null)
      await refresh()
      toast.success('Tenant updated')
    } catch (e) {
      toast.error(errorMessage(e, 'Failed to update tenant'))
    } finally {
      setBusy(false)
    }
  }

  async function toggleTenant(tenant) {
    const next = tenant.status === 'active' ? 'suspended' : 'active'
    if (tenant.isManagement || tenant.is_management) return
    setBusy(true)
    try {
      await apiUpdatePlatformTenant(tenant.id, { status: next })
      await refresh()
      toast.success(`${tenant.name} ${next === 'active' ? 'activated' : 'suspended'}`)
    } catch (e) {
      toast.error(errorMessage(e, 'Failed to update status'))
    } finally {
      setBusy(false)
    }
  }

  async function openAdmins(tenant) {
    setAdminTenant(tenant)
    setAdmins(null)
    setCredentials(null)
    try {
      const rows = await apiListPlatformTenantAdmins(tenant.id)
      setAdmins(Array.isArray(rows) ? rows : [])
    } catch (e) {
      setAdmins([])
      toast.error(errorMessage(e, 'Failed to load tenant admins'))
    }
  }

  async function createAdmin(event) {
    event.preventDefault()
    if (!adminTenant) return
    setBusy(true)
    try {
      const result = await apiCreatePlatformTenantAdmin(adminTenant.id, {
        ...adminForm,
        password: adminForm.password || undefined,
      })
      setCredentials(result)
      setAdminForm({ email: '', name: '', password: '' })
      const rows = await apiListPlatformTenantAdmins(adminTenant.id)
      setAdmins(Array.isArray(rows) ? rows : [])
      await refresh()
      toast.success('Tenant administrator created')
    } catch (e) {
      toast.error(errorMessage(e, 'Failed to create administrator'))
    } finally {
      setBusy(false)
    }
  }

  async function togglePlatformAccess(admin) {
    if (!adminTenant || !isPrimaryPlatformAdmin) return
    const next = !(admin.isPlatformAdmin ?? admin.is_platform_admin)
    setBusy(true)
    try {
      await apiSetPlatformAdminAccess(adminTenant.id, admin.id, next)
      const rows = await apiListPlatformTenantAdmins(adminTenant.id)
      setAdmins(Array.isArray(rows) ? rows : [])
      toast.success(next ? 'Platform admin granted' : 'Platform admin revoked')
    } catch (e) {
      toast.error(errorMessage(e, 'Failed to update platform access'))
    } finally {
      setBusy(false)
    }
  }

  async function exportTenant(tenant) {
    setBusy(true)
    try {
      const result = await apiExportPlatformTenant(tenant.id)
      if (result.downloadUrl) {
        const res = await apiClient.get(result.downloadUrl, { responseType: 'blob' })
        const url = URL.createObjectURL(res.data)
        const a = document.createElement('a')
        a.href = url
        a.download = `${tenant.slug || tenant.id}-export.zip`
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(url), 10_000)
      }
      toast.success(`Export ${result.status || 'completed'} — download started`)
    } catch (e) {
      toast.error(errorMessage(e, 'Failed to export tenant'))
    } finally {
      setBusy(false)
    }
  }

  const columns = useMemo(
    () => [
      columnHelper.accessor('name', {
        header: 'Tenant',
        cell: (info) => {
          const row = info.row.original
          const management = row.isManagement ?? row.is_management
          return (
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900 dark:text-white">{info.getValue()}</span>
                {management ? <Badge tone="violet">Master</Badge> : null}
              </div>
              <div className="mt-0.5 font-mono text-xs text-slate-500">{row.slug}</div>
            </div>
          )
        },
      }),
      columnHelper.accessor('status', {
        header: 'Status',
        cell: (info) => (
          <Badge tone={info.getValue() === 'active' ? 'green' : 'red'}>{info.getValue()}</Badge>
        ),
        filterFn: 'equals',
        meta: {
          filter: 'select',
          filterLabel: 'Status',
          options: [
            { value: 'active', label: 'Active' },
            { value: 'suspended', label: 'Suspended' },
            { value: 'provisioning', label: 'Provisioning' },
          ],
        },
      }),
      columnHelper.accessor('plan', {
        header: 'Plan',
        cell: (info) => info.getValue() || '—',
      }),
      columnHelper.accessor((row) => row.subscriptionStatus ?? row.subscription_status, {
        id: 'subscription',
        header: 'Subscription',
        cell: (info) => info.getValue() || '—',
      }),
      columnHelper.accessor((row) => row.userCount ?? row.user_count ?? 0, {
        id: 'users',
        header: 'Users',
      }),
      columnHelper.accessor(
        (row) =>
          Number(row.clientCount ?? row.client_count ?? 0) +
          Number(row.enquiryCount ?? row.enquiry_count ?? 0) +
          Number(row.quotationCount ?? row.quotation_count ?? 0),
        {
          id: 'crmActivity',
          header: 'CRM records',
        },
      ),
      columnHelper.accessor((row) => row.createdAt || row.created_at, {
        id: 'createdAt',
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
        cell: ({ row }) => {
          const tenant = row.original
          const management = tenant.isManagement ?? tenant.is_management
          const active = tenant.status === 'active'
          return (
            <div className={ROW_ACTIONS_CLASS}>
              <IconButton action="view" title="View" onClick={() => setViewTenant(tenant)}>
                {icons.eye}
              </IconButton>
              <IconButton
                action="edit"
                title="Edit"
                onClick={() =>
                  setEditTenant({
                    ...tenant,
                    modules: resolveModuleCascade(
                      tenant.modules || allModulesOn,
                      moduleCatalog,
                    ),
                  })
                }
              >
                {icons.pencil}
              </IconButton>
              <IconButton action="view" title="Administrators" onClick={() => void openAdmins(tenant)}>
                {icons.users}
              </IconButton>
              <IconButton
                action="view"
                title="Export"
                disabled={busy}
                onClick={() => void exportTenant(tenant)}
              >
                {icons.download}
              </IconButton>
              {!management ? (
                <IconButton
                  action={active ? 'delete' : 'edit'}
                  title={active ? 'Suspend' : 'Activate'}
                  disabled={busy}
                  onClick={() => void toggleTenant(tenant)}
                >
                  {active ? icons.ban : icons.check}
                </IconButton>
              ) : null}
            </div>
          )
        },
        enableSorting: false,
      }),
    ],
    [busy],
  )

  if (!isAuthed) return <Navigate to="/login" replace state={{ from: { pathname: '/platform' }, platformRequired: true }} />
  if (!isPlatformAdmin) {
    return <Navigate to="/login" replace state={{ from: { pathname: '/platform' }, platformRequired: true }} />
  }

  return (
    <div className="space-y-8">
      {auditRequests.some((r) => r.status === 'pending') ? (
        <Card className="p-4">
          <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">
            Pending demo requests
          </h2>
          <ul className="mt-3 space-y-2">
            {auditRequests
              .filter((r) => r.status === 'pending')
              .map((r) => (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 border border-slate-200 px-3 py-2 text-sm"
                >
                  <div>
                    <div className="font-semibold">{r.companyName || r.company_name}</div>
                    <div className="text-xs text-slate-500">
                      {r.contactName || r.contact_name} · {r.contactEmail || r.contact_email}
                      {(r.rfpDeadline || r.rfp_deadline)
                        ? ` · RFP ${r.rfpDeadline || r.rfp_deadline}`
                        : ''}
                      {r.hasProposal || r.proposalFileName
                        ? ` · Proposal: ${r.proposalFileName || 'attached'}`
                        : ''}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {(r.hasProposal || r.proposalFileName) && (
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => {
                          window.open(
                            `/api/platform/demo-requests/${encodeURIComponent(r.id)}/proposal`,
                            '_blank',
                            'noopener',
                          )
                        }}
                      >
                        Proposal
                      </Button>
                    )}
                    <Button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true)
                        try {
                          const result = await apiApproveAuditRequest(r.id)
                          setCredentials(result)
                          toast.success('Trial workspace provisioned')
                          await refresh()
                        } catch (e) {
                          toast.error(errorMessage(e, 'Approve failed'))
                        } finally {
                          setBusy(false)
                        }
                      }}
                    >
                      Approve
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true)
                        try {
                          await apiRejectAuditRequest(r.id, 'Not eligible')
                          toast.success('Request rejected')
                          await refresh()
                        } catch (e) {
                          toast.error(errorMessage(e, 'Reject failed'))
                        } finally {
                          setBusy(false)
                        }
                      }}
                    >
                      Reject
                    </Button>
                  </div>
                </li>
              ))}
          </ul>
        </Card>
      ) : null}

      {contactInquiries.length ? (
        <Card className="p-4">
          <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">
            Contact inquiries
          </h2>
          <ul className="mt-3 space-y-2">
            {contactInquiries.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-start justify-between gap-2 border border-slate-200 px-3 py-2 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{r.companyName || r.company_name}</div>
                  <div className="text-xs text-slate-500">
                    {r.contactName || r.contact_name} · {r.contactEmail || r.contact_email}
                    {r.phone ? ` · ${r.phone}` : ''}
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-slate-700">
                    {r.message}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true)
                    try {
                      await apiPatchContactInquiry(r.id, { status: 'closed' })
                      toast.success('Marked closed')
                      await refreshContactInquiries()
                    } catch (e) {
                      toast.error(errorMessage(e, 'Update failed'))
                    } finally {
                      setBusy(false)
                    }
                  }}
                >
                  Mark closed
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--lcm-border,#e2e8f0)] pb-5">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[var(--lcm-primary)]">
            Platform
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[var(--lcm-text,#0f172a)]">
            Tenants
          </h1>
          <p className="mt-1 max-w-xl text-sm text-[var(--lcm-text-muted,#556174)]">
            Create and manage every customer workspace — plans, modes, and module enable/disable.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="neutral" onClick={() => void refresh()} disabled={busy || loading}>
            Refresh
          </Button>
          <Button
            onClick={() => {
              setCredentials(null)
              setCreateForm({ ...EMPTY_TENANT, modules: allModulesOn })
              setCreateOpen(true)
            }}
            disabled={loading}
          >
            New tenant
          </Button>
        </div>
      </div>

      <PlatformWorkspaceCard onCreated={refresh} />

      <Card
        title="Workspaces"
        subtitle={
          hasMore || tenantsTotal > tenants.length
            ? `Showing ${tenants.length} of ${tenantsTotal} (newest first)`
            : 'Sort, search, filter, paginate'
        }
        accent="from-slate-600 to-slate-900"
      >
        <ListPageBody
          loading={loading}
          error={listError}
          onRetry={refresh}
          loadingSubtitle="Loading tenants…"
        >
          <DataTable columns={columns} data={tenants} paginate={false} />
          {hasMore ? (
            <div className="mt-4 flex justify-center">
              <Button type="button" variant="outline" disabled={loadingMore} onClick={() => void loadMore()}>
                {loadingMore ? 'Loading…' : `Load more (${tenants.length} / ${tenantsTotal})`}
              </Button>
            </div>
          ) : null}
        </ListPageBody>
      </Card>

      <Modal open={createOpen} title="Create customer tenant" onClose={() => setCreateOpen(false)} wide>
        <form className="space-y-4" onSubmit={createTenant}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Workspace name">
              <Input
                required
                value={createForm.name}
                onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
              />
            </Field>
            <Field label="Slug" hint="Lowercase subdomain, e.g. acme-logistics">
              <Input
                required
                pattern="[a-z0-9][a-z0-9-]*"
                value={createForm.slug}
                onChange={(e) => setCreateForm({ ...createForm, slug: e.target.value.toLowerCase() })}
              />
            </Field>
            <Field label="First admin name">
              <Input
                value={createForm.adminName}
                onChange={(e) => setCreateForm({ ...createForm, adminName: e.target.value })}
              />
            </Field>
            <Field label="First admin email">
              <Input
                required
                type="email"
                value={createForm.adminEmail}
                onChange={(e) => setCreateForm({ ...createForm, adminEmail: e.target.value })}
              />
            </Field>
            <Field label="Plan">
              <Select
                value={createForm.plan}
                onChange={(e) => setCreateForm({ ...createForm, plan: e.target.value })}
              >
                <option value="starter">Starter</option>
                <option value="growth">Growth</option>
                <option value="business">Business</option>
              </Select>
            </Field>
            <Field label="Mode" hint="Sandbox/audit set a TTL and show the header timer">
              <Select
                value={createForm.mode}
                onChange={(e) => setCreateForm({ ...createForm, mode: e.target.value })}
              >
                <option value="production">Production</option>
                <option value="sandbox">Sandbox trial</option>
                <option value="audit">Audit box</option>
              </Select>
            </Field>
            <Field label="Trial days" hint="Optional override when mode is sandbox/audit">
              <Input
                type="number"
                min={1}
                max={365}
                value={createForm.trialDays}
                onChange={(e) => setCreateForm({ ...createForm, trialDays: e.target.value })}
              />
            </Field>
            <Field label="Temporary password" hint="Leave blank to generate securely">
              <Input
                type="password"
                value={createForm.adminPassword}
                onChange={(e) => setCreateForm({ ...createForm, adminPassword: e.target.value })}
              />
            </Field>
          </div>
          <ModuleChecklist
            catalog={moduleCatalog}
            value={createForm.modules || allModulesOn}
            onChange={(modules) => setCreateForm({ ...createForm, modules })}
          />
          <Credentials result={credentials} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              Close
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Creating…' : 'Create tenant'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editTenant)} title="Edit tenant" onClose={() => setEditTenant(null)}>
        {editTenant ? (
          <form className="space-y-4" onSubmit={saveTenant}>
            <Field label="Workspace name">
              <Input
                required
                value={editTenant.name}
                onChange={(e) => setEditTenant({ ...editTenant, name: e.target.value })}
              />
            </Field>
            <Field label="Status">
              <Select
                value={editTenant.status}
                disabled={editTenant.isManagement ?? editTenant.is_management}
                onChange={(e) => setEditTenant({ ...editTenant, status: e.target.value })}
              >
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
              </Select>
            </Field>
            <Field label="Plan">
              <Select
                value={editTenant.plan || ''}
                onChange={(e) => setEditTenant({ ...editTenant, plan: e.target.value })}
              >
                <option value="">No plan</option>
                <option value="starter">Starter</option>
                <option value="growth">Growth</option>
                <option value="business">Business</option>
              </Select>
            </Field>
            <ModuleChecklist
              catalog={moduleCatalog}
              value={editTenant.modules || allModulesOn}
              onChange={(modules) => setEditTenant({ ...editTenant, modules })}
            />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setEditTenant(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                Save changes
              </Button>
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(viewTenant)}
        title={viewTenant?.name || 'Tenant'}
        onClose={() => setViewTenant(null)}
      >
        {viewTenant ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-slate-500">Slug</dt>
            <dd className="font-mono">{viewTenant.slug}</dd>
            <dt className="text-slate-500">Status</dt>
            <dd className="capitalize">{viewTenant.status}</dd>
            <dt className="text-slate-500">Plan</dt>
            <dd>{viewTenant.plan || '—'}</dd>
            <dt className="text-slate-500">Users</dt>
            <dd>{viewTenant.userCount ?? viewTenant.user_count ?? 0}</dd>
            <dt className="text-slate-500">Clients</dt>
            <dd>{viewTenant.clientCount ?? viewTenant.client_count ?? 0}</dd>
            <dt className="text-slate-500">Enquiries</dt>
            <dd>{viewTenant.enquiryCount ?? viewTenant.enquiry_count ?? 0}</dd>
            <dt className="text-slate-500">Quotations</dt>
            <dd>{viewTenant.quotationCount ?? viewTenant.quotation_count ?? 0}</dd>
            <dt className="text-slate-500">Invoices</dt>
            <dd>{viewTenant.invoiceCount ?? viewTenant.invoice_count ?? 0}</dd>
            <dt className="text-slate-500">Shipments</dt>
            <dd>{viewTenant.shipmentCount ?? viewTenant.shipment_count ?? 0}</dd>
            <ModuleSummary modules={viewTenant.modules} catalog={moduleCatalog} />
          </dl>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(adminTenant)}
        title={`${adminTenant?.name || ''} administrators`}
        onClose={() => setAdminTenant(null)}
        wide
      >
        <div className="mb-5 space-y-2">
          {admins == null ? (
            <Skeleton className="h-10 w-full" />
          ) : admins.length ? (
            admins.map((admin) => {
              const platform = admin.isPlatformAdmin ?? admin.is_platform_admin
              const primary = admin.isPrimaryPlatformAdmin ?? admin.id === 'u_admin'
              const managementTenant =
                (adminTenant?.isManagement ?? adminTenant?.is_management) === true
              return (
                <div
                  key={admin.id}
                  className="flex flex-wrap items-center justify-between gap-3 border border-slate-200 p-3 dark:border-slate-700"
                >
                  <div>
                    <div className="font-medium">{admin.name}</div>
                    <div className="text-xs text-slate-500">{admin.email}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {admin.isSuperUser ?? admin.is_super_user ? (
                      <Badge tone="blue">Super admin</Badge>
                    ) : null}
                    {platform ? <Badge tone="violet">Platform admin</Badge> : null}
                    {primary ? <Badge tone="yellow">Primary</Badge> : null}
                    {isPrimaryPlatformAdmin && managementTenant && !primary ? (
                      <Button
                        variant={platform ? 'warning' : 'outline'}
                        className="!px-3 !py-1.5"
                        disabled={busy}
                        onClick={() => void togglePlatformAccess(admin)}
                      >
                        {platform ? 'Revoke platform' : 'Make platform admin'}
                      </Button>
                    ) : null}
                  </div>
                </div>
              )
            })
          ) : (
            <p className="text-sm text-slate-500">No administrators found.</p>
          )}
        </div>
        <form
          className="space-y-3 border-t border-slate-200 pt-5 dark:border-slate-700"
          onSubmit={createAdmin}
        >
          <h3 className="font-semibold">Add administrator</h3>
          <Field label="Name">
            <Input
              value={adminForm.name}
              onChange={(e) => setAdminForm({ ...adminForm, name: e.target.value })}
            />
          </Field>
          <Field label="Email">
            <Input
              required
              type="email"
              value={adminForm.email}
              onChange={(e) => setAdminForm({ ...adminForm, email: e.target.value })}
            />
          </Field>
          <Field label="Temporary password" hint="Leave blank to generate securely">
            <Input
              type="password"
              value={adminForm.password}
              onChange={(e) => setAdminForm({ ...adminForm, password: e.target.value })}
            />
          </Field>
          <Credentials result={credentials} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAdminTenant(null)}>
              Close
            </Button>
            <Button type="submit" disabled={busy}>
              Add administrator
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
