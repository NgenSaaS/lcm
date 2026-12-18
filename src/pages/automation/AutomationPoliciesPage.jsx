import { useEffect, useId, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Alert } from '../../components/ui/Alert'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { Select } from '../../components/ui/Select'
import { Skeleton } from '../../components/ui/Skeleton'
import { isApiMode } from '../../services/apiMode'
import {
  apiCreateBranch,
  apiDeletePolicy,
  apiListBranches,
  apiListPolicies,
  apiListRuns,
  apiSavePolicy,
  apiSetUserBranch,
} from '../../services/automationApi'
import { apiListUsers } from '../../services/crmApi'
import { CLASSIFICATION_LABELS, apiErrorMessage, buildPolicyBody, formatWhen } from './automationShared'

const EMPTY = {
  scope: 'global',
  branchId: '',
  userId: '',
  enabled: true,
  pendingThreshold: 10,
  minConfidencePct: 85,
  requireMandatoryFields: true,
  eligibleCategories: ['NEW_FREIGHT_ENQUIRY', 'QUOTATION_REQUEST'],
  gracePeriodMinutes: 15,
  maxBatchSize: 25,
  maxApprovalsPerRun: 50,
  maxRetries: 3,
}

function toForm(p) {
  if (!p) return { ...EMPTY }
  return {
    scope: p.scope,
    branchId: p.branchId || '',
    userId: p.userId || '',
    enabled: p.enabled,
    pendingThreshold: p.pendingThreshold,
    minConfidencePct: Math.round(p.minConfidence * 100),
    requireMandatoryFields: p.requireMandatoryFields,
    eligibleCategories: p.eligibleCategories || [],
    gracePeriodMinutes: p.gracePeriodMinutes,
    maxBatchSize: p.maxBatchSize,
    maxApprovalsPerRun: p.maxApprovalsPerRun,
    maxRetries: p.maxRetries,
  }
}

/** Title block for edge-to-edge cards (Card's `flush` mode drops all padding). */
function FlushHeader({ title, subtitle }) {
  return (
    <div className="border-b border-[var(--lcm-border)] px-4 py-3 sm:px-6">
      <h3 className="text-lg font-semibold tracking-tight text-[var(--lcm-text)]">{title}</h3>
      {subtitle ? <p className="mt-1 text-sm text-[var(--lcm-text-muted)]">{subtitle}</p> : null}
    </div>
  )
}

function NumberField({ id, label, value, onChange, hint, min = 0, max }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-semibold text-[var(--lcm-text-muted)]">
        {label}
      </label>
      <Input
        id={id}
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-describedby={hint ? `${id}-hint` : undefined}
      />
      {hint ? (
        <p id={`${id}-hint`} className="mt-1 text-xs text-[var(--lcm-text-muted)]">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

function PolicyDialog({ open, policy, categories, branches, users, onClose, onSaved }) {
  const [f, setF] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const id = useId()
  useEffect(() => {
    if (open) {
      setF(toForm(policy))
      setError('')
    }
  }, [open, policy])
  const set = (k) => (v) => setF((prev) => ({ ...prev, [k]: v }))
  const editing = Boolean(policy)

  async function submit(e) {
    e.preventDefault()
    const { body, error: err } = buildPolicyBody(f)
    if (err) {
      setError(err)
      return
    }
    setBusy(true)
    try {
      await apiSavePolicy(body)
      toast.success('Policy saved')
      onSaved()
    } catch (ex) {
      setError(apiErrorMessage(ex, 'Policy could not be saved'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} title={editing ? 'Edit auto-approval policy' : 'New auto-approval policy'} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error ? (
          <Alert variant="danger" role="alert">
            {error}
          </Alert>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor={`${id}-scope`} className="mb-1 block text-xs font-semibold text-[var(--lcm-text-muted)]">
              Applies to
            </label>
            <Select id={`${id}-scope`} value={f.scope} onChange={(e) => set('scope')(e.target.value)} disabled={editing}>
              <option value="global">Whole workspace</option>
              <option value="branch">A branch</option>
              <option value="user">One sales member</option>
            </Select>
          </div>
          {f.scope === 'branch' ? (
            <div>
              <label htmlFor={`${id}-branch`} className="mb-1 block text-xs font-semibold text-[var(--lcm-text-muted)]">
                Branch
              </label>
              <Select id={`${id}-branch`} value={f.branchId} onChange={(e) => set('branchId')(e.target.value)} disabled={editing}>
                <option value="">Choose…</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}
          {f.scope === 'user' ? (
            <div>
              <label htmlFor={`${id}-user`} className="mb-1 block text-xs font-semibold text-[var(--lcm-text-muted)]">
                Sales member
              </label>
              <Select id={`${id}-user`} value={f.userId} onChange={(e) => set('userId')(e.target.value)} disabled={editing}>
                <option value="">Choose…</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name || u.email}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}
          <label className="flex items-center gap-2 self-end pb-2 text-sm font-semibold">
            <input type="checkbox" checked={f.enabled} onChange={(e) => set('enabled')(e.target.checked)} />
            Enabled
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <NumberField
            id={`${id}-threshold`}
            label="Pending threshold"
            value={f.pendingThreshold}
            onChange={set('pendingThreshold')}
            hint="Auto-approval starts only when a member has MORE than this many eligible drafts waiting. With 10, the 11th draft triggers it."
          />
          <NumberField
            id={`${id}-conf`}
            label="Minimum confidence (%)"
            value={f.minConfidencePct}
            onChange={set('minConfidencePct')}
            max={100}
            hint="Drafts below this extraction confidence always stay for manual review."
          />
        </div>

        <fieldset>
          <legend className="mb-1 text-xs font-semibold text-[var(--lcm-text-muted)]">Eligible categories</legend>
          <div className="flex flex-wrap gap-4">
            {categories.map((c) => (
              <label key={c} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={f.eligibleCategories.includes(c)}
                  onChange={(e) =>
                    set('eligibleCategories')(
                      e.target.checked ? [...f.eligibleCategories, c] : f.eligibleCategories.filter((x) => x !== c),
                    )
                  }
                />
                {CLASSIFICATION_LABELS[c] || c}
              </label>
            ))}
          </div>
        </fieldset>

        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={f.requireMandatoryFields}
            onChange={(e) => set('requireMandatoryFields')(e.target.checked)}
          />
          <span>
            <span className="font-semibold">Require complete shipment details</span>
            <span className="block text-xs text-[var(--lcm-text-muted)]">
              Drafts missing origin, destination, mode, commodity or quantity are never auto-approved.
            </span>
          </span>
        </label>

        <details className="border border-[var(--lcm-border)] p-3">
          <summary className="cursor-pointer text-sm font-semibold">Advanced limits</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <NumberField
              id={`${id}-grace`}
              label="Grace period (minutes)"
              value={f.gracePeriodMinutes}
              onChange={set('gracePeriodMinutes')}
              hint="New drafts are left for a person to review for at least this long."
            />
            <NumberField id={`${id}-batch`} label="Batch size" value={f.maxBatchSize} onChange={set('maxBatchSize')} min={1} />
            <NumberField
              id={`${id}-max`}
              label="Max approvals per run"
              value={f.maxApprovalsPerRun}
              onChange={set('maxApprovalsPerRun')}
              min={1}
            />
            <NumberField id={`${id}-retries`} label="Retries on failure" value={f.maxRetries} onChange={set('maxRetries')} />
          </div>
        </details>

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save policy'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function BranchesCard({ branches, users, onChanged }) {
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [assignUser, setAssignUser] = useState('')
  const [assignBranch, setAssignBranch] = useState('')
  const [busy, setBusy] = useState(false)
  const id = useId()

  async function create(e) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    try {
      await apiCreateBranch({ name: name.trim(), code: code.trim() || undefined })
      setName('')
      setCode('')
      toast.success('Branch created')
      onChanged()
    } catch (err) {
      toast.error(apiErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  async function assign(e) {
    e.preventDefault()
    if (!assignUser) return
    setBusy(true)
    try {
      await apiSetUserBranch(assignUser, assignBranch || null)
      toast.success('Branch assignment saved')
      onChanged()
    } catch (err) {
      toast.error(apiErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="Branches" subtitle="Group sales members so a branch can have its own policy.">
      {branches.length ? (
        <ul className="mb-4 divide-y divide-[var(--lcm-border)] text-sm">
          {branches.map((b) => (
            <li key={b.id} className="flex items-center gap-2 py-2">
              <span className="font-medium">{b.name}</span>
              {b.code ? <span className="text-xs text-[var(--lcm-text-muted)]">{b.code}</span> : null}
              <span className="ml-auto text-xs text-[var(--lcm-text-muted)]">
                {b.memberCount} member{b.memberCount === 1 ? '' : 's'}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-4 text-sm text-[var(--lcm-text-muted)]">No branches yet.</p>
      )}
      <form onSubmit={create} className="mb-4 grid gap-2 sm:grid-cols-[1fr_8rem_auto] sm:items-end">
        <div>
          <label htmlFor={`${id}-name`} className="mb-1 block text-xs font-semibold text-[var(--lcm-text-muted)]">
            New branch name
          </label>
          <Input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div>
          <label htmlFor={`${id}-code`} className="mb-1 block text-xs font-semibold text-[var(--lcm-text-muted)]">
            Code
          </label>
          <Input id={`${id}-code`} value={code} onChange={(e) => setCode(e.target.value)} maxLength={16} />
        </div>
        <Button type="submit" variant="outline" disabled={busy || !name.trim()}>
          Add branch
        </Button>
      </form>
      <form onSubmit={assign} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div>
          <label htmlFor={`${id}-au`} className="mb-1 block text-xs font-semibold text-[var(--lcm-text-muted)]">
            Sales member
          </label>
          <Select id={`${id}-au`} value={assignUser} onChange={(e) => setAssignUser(e.target.value)}>
            <option value="">Choose…</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name || u.email}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label htmlFor={`${id}-ab`} className="mb-1 block text-xs font-semibold text-[var(--lcm-text-muted)]">
            Branch
          </label>
          <Select id={`${id}-ab`} value={assignBranch} onChange={(e) => setAssignBranch(e.target.value)}>
            <option value="">No branch</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" variant="neutral" disabled={busy || !assignUser}>
          Assign
        </Button>
      </form>
    </Card>
  )
}

/**
 * Admin: threshold-based auto-approval. The backend applies these rules deterministically
 * (Sales member > Branch > Global); the AI never approves anything.
 */
export function AutomationPoliciesPage() {
  const queryClient = useQueryClient()
  const api = isApiMode()
  const [editing, setEditing] = useState(undefined) // undefined = closed, null = new
  const [deleting, setDeleting] = useState(null)

  const policies = useQuery({ queryKey: ['automation', 'policies'], queryFn: apiListPolicies, enabled: api })
  const branches = useQuery({ queryKey: ['automation', 'branches'], queryFn: apiListBranches, enabled: api })
  const runs = useQuery({ queryKey: ['automation', 'runs'], queryFn: apiListRuns, enabled: api, refetchInterval: 60_000 })
  const users = useQuery({
    queryKey: ['users', 'automation-filter'],
    queryFn: () => apiListUsers('all', { limit: 200 }),
    enabled: api,
    staleTime: 5 * 60_000,
  })
  const branchList = branches.data?.items || []
  const userList = useMemo(
    () => (users.data?.items || []).filter((u) => ['sales', 'admin', 'boss'].includes(u.role)),
    [users.data],
  )
  const nameOfBranch = (bid) => branchList.find((b) => b.id === bid)?.name || 'Unknown branch'
  const nameOfUser = (uid) => {
    const u = userList.find((x) => x.id === uid)
    return u?.name || u?.email || 'Unknown member'
  }

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ['automation'] })
  }

  if (!api) {
    return (
      <Alert variant="info" title="Policies need the CRM server">
        Auto-approval is not available in local demo mode.
      </Alert>
    )
  }
  if (policies.error?.response?.status === 403) {
    return <Alert variant="warning" title="Admins only">Only admins can manage auto-approval policies.</Alert>
  }

  const items = policies.data?.items || []
  const categories = policies.data?.categories || ['NEW_FREIGHT_ENQUIRY', 'NEW_SALES_LEAD', 'QUOTATION_REQUEST']

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[var(--lcm-text)]">Auto-approval</h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--lcm-text-muted)]">
            When a sales member falls behind, the oldest drafts that pass every safeguard are approved automatically so
            clients are not kept waiting. A member policy overrides a branch policy, which overrides the workspace
            policy. Approval is decided by these rules — never by the AI.
          </p>
        </div>
        <Button onClick={() => setEditing(null)}>New policy</Button>
      </div>

      <Card flush>
        <FlushHeader title="Policies" />
        {policies.isLoading ? (
          <div className="p-4">
            <Skeleton className="h-24 w-full" />
          </div>
        ) : policies.error ? (
          <div className="p-4">
            <Alert variant="danger">{apiErrorMessage(policies.error)}</Alert>
          </div>
        ) : items.length === 0 ? (
          <p className="p-4 text-sm text-[var(--lcm-text-muted)]">
            No policies — every draft waits for a person. Add a workspace policy to turn auto-approval on.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">Auto-approval policies</caption>
              <thead className="bg-[var(--lcm-table-header)] text-left text-xs uppercase tracking-wider text-[var(--lcm-text-muted)]">
                <tr>
                  <th scope="col" className="px-4 py-2">Applies to</th>
                  <th scope="col" className="px-4 py-2">Status</th>
                  <th scope="col" className="px-4 py-2">Triggers above</th>
                  <th scope="col" className="px-4 py-2">Min confidence</th>
                  <th scope="col" className="px-4 py-2">Categories</th>
                  <th scope="col" className="px-4 py-2"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--lcm-border)]">
                {items.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-2 font-medium">
                      {p.scope === 'global' ? 'Whole workspace' : p.scope === 'branch' ? `Branch · ${nameOfBranch(p.branchId)}` : `Member · ${nameOfUser(p.userId)}`}
                    </td>
                    <td className="px-4 py-2">
                      <Badge tone={p.enabled ? 'green' : 'neutral'}>{p.enabled ? 'On' : 'Off'}</Badge>
                    </td>
                    <td className="px-4 py-2 tabular-nums">{p.pendingThreshold} pending</td>
                    <td className="px-4 py-2 tabular-nums">{Math.round(p.minConfidence * 100)}%</td>
                    <td className="px-4 py-2 text-xs">{(p.eligibleCategories || []).map((c) => CLASSIFICATION_LABELS[c] || c).join(', ')}</td>
                    <td className="whitespace-nowrap px-4 py-2 text-right">
                      <Button variant="outline" className="!py-1" onClick={() => setEditing(p)}>
                        Edit
                      </Button>{' '}
                      <Button variant="ghost" className="!py-1" onClick={() => setDeleting(p)}>
                        Delete
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <BranchesCard branches={branchList} users={userList} onChanged={refresh} />
        <Card flush>
          <FlushHeader title="Recent runs" subtitle="Each time a policy was triggered." />
          {runs.isLoading ? (
            <div className="p-4">
              <Skeleton className="h-24 w-full" />
            </div>
          ) : (runs.data?.items || []).length === 0 ? (
            <p className="p-4 text-sm text-[var(--lcm-text-muted)]">No auto-approval runs yet.</p>
          ) : (
            <ul className="divide-y divide-[var(--lcm-border)] text-sm">
              {runs.data.items.map((r) => (
                <li key={r.id} className="px-4 py-2">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{r.salesUserName || 'Unknown member'}</span>
                    <Badge tone={r.status === 'failed' ? 'red' : r.approvedCount ? 'green' : 'neutral'}>{r.status}</Badge>
                    <span className="ml-auto text-xs text-[var(--lcm-text-muted)]">{formatWhen(r.startedAt)}</span>
                  </span>
                  <span className="block text-xs text-[var(--lcm-text-muted)]">
                    {r.pendingEligible} eligible vs threshold {r.threshold} · approved {r.approvedCount}
                    {r.policyScope ? ` · ${r.policyScope} policy` : ''}
                    {r.error ? ` · ${r.error}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <PolicyDialog
        open={editing !== undefined}
        policy={editing}
        categories={categories}
        branches={branchList}
        users={userList}
        onClose={() => setEditing(undefined)}
        onSaved={() => {
          setEditing(undefined)
          refresh()
        }}
      />
      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete policy?"
        message="Drafts covered by this policy fall back to the next policy (branch, then workspace) or to manual review."
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          try {
            await apiDeletePolicy(deleting.id)
            toast.success('Policy deleted')
            refresh()
          } catch (err) {
            toast.error(apiErrorMessage(err))
          } finally {
            setDeleting(null)
          }
        }}
      />
    </div>
  )
}
