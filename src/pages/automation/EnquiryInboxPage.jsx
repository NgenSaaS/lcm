import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Alert } from '../../components/ui/Alert'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { Skeleton } from '../../components/ui/Skeleton'
import { isApiMode } from '../../services/apiMode'
import { apiAutomationSummary, apiListDrafts } from '../../services/automationApi'
import { apiListUsers } from '../../services/crmApi'
import { useEffectiveRole } from '../../hooks/useEffectiveRole'
import { useIsSuperUser } from '../../hooks/useIsSuperUser'
import { DraftReviewPanel } from './DraftReviewPanel'
import {
  BUCKETS,
  CHANNEL_LABELS,
  CLASSIFICATION_LABELS,
  STATUS_META,
  apiErrorMessage,
  confidenceTone,
  fieldLabel,
  formatConfidence,
  formatWhen,
  isAutomationManager,
} from './automationShared'

const PAGE = 50

function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

function DraftRow({ d, selected, onSelect }) {
  const status = STATUS_META[d.status] || { label: d.status, tone: 'neutral' }
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(d.id)}
        aria-current={selected ? 'true' : undefined}
        data-testid={`draft-row-${d.id}`}
        className={`lcm-transition block w-full cursor-pointer border-l-4 px-4 py-3 text-left hover:bg-[var(--lcm-primary-soft)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--lcm-primary)] ${
          selected ? 'border-[var(--lcm-primary)] bg-[var(--lcm-primary-soft)]' : 'border-transparent'
        }`}
      >
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate font-semibold">{d.clientName || 'Unknown client'}</span>
          <span className="shrink-0 text-xs text-[var(--lcm-text-muted)]">{formatWhen(d.createdAt)}</span>
        </span>
        <span className="mt-0.5 line-clamp-2 block text-sm text-[var(--lcm-text-muted)]">
          {d.summary || CLASSIFICATION_LABELS[d.classification] || 'No summary'}
        </span>
        <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <Badge tone={status.tone}>{status.label}</Badge>
          <Badge tone={confidenceTone(d.confidence)}>{formatConfidence(d.confidence)}</Badge>
          {d.channel ? <span className="text-xs">{CHANNEL_LABELS[d.channel] || d.channel}</span> : null}
          {d.missingFields?.length ? (
            <span className="text-xs text-[var(--lcm-warning-ink)]" title={d.missingFields.map(fieldLabel).join(', ')}>
              {d.missingFields.length} missing
            </span>
          ) : null}
          {d.salesUserName ? <span className="ml-auto text-xs text-[var(--lcm-text-muted)]">{d.salesUserName}</span> : null}
        </span>
      </button>
    </li>
  )
}

/**
 * Enquiry inbox: drafts created from client e-mails, WhatsApp and SMS sent to the sales team's
 * verified channels. Nothing becomes an enquiry until a person approves it here or an
 * auto-approval policy does.
 */
export function EnquiryInboxPage() {
  const [params, setParams] = useSearchParams()
  const role = useEffectiveRole()
  const isSuperUser = useIsSuperUser()
  const manager = isAutomationManager(role, isSuperUser)
  const bucket = BUCKETS.some((b) => b.code === params.get('bucket')) ? params.get('bucket') : 'pending'
  const draftId = params.get('draft')
  const [search, setSearch] = useState('')
  const q = useDebounced(search.trim())
  const [salesUserId, setSalesUserId] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const panelRef = useRef(null)
  const api = isApiMode()

  const summary = useQuery({
    queryKey: ['automation', 'summary'],
    queryFn: apiAutomationSummary,
    enabled: api,
    refetchInterval: 60_000,
  })
  const list = useQuery({
    queryKey: ['automation', 'drafts', bucket, q, salesUserId, limit],
    queryFn: () => apiListDrafts({ bucket, q, salesUserId: salesUserId || undefined, limit }),
    enabled: api,
    refetchInterval: 60_000,
    placeholderData: (prev) => prev,
  })
  const users = useQuery({
    queryKey: ['users', 'automation-filter'],
    queryFn: () => apiListUsers('all', { limit: 200 }),
    enabled: api && manager,
    staleTime: 5 * 60_000,
  })
  const salesUsers = useMemo(
    () => (users.data?.items || []).filter((u) => ['sales', 'admin', 'boss'].includes(u.role)),
    [users.data],
  )

  useEffect(() => setLimit(PAGE), [bucket, q, salesUserId])

  function setParam(next) {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) {
      if (v) p.set(k, v)
      else p.delete(k)
    }
    setParams(p, { replace: false })
  }

  function openDraft(id) {
    setParam({ draft: id })
    requestAnimationFrame(() => panelRef.current?.focus())
  }

  if (!api) {
    return (
      <Alert variant="info" title="Enquiry inbox needs the CRM server">
        Automated enquiry capture runs against the live CRM API and is not available in local demo mode.
      </Alert>
    )
  }

  const counts = summary.data?.counts || {}
  const items = list.data?.items || []

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[var(--lcm-text)]">Enquiry inbox</h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--lcm-text-muted)]">
            Enquiries your clients sent by e-mail, WhatsApp or SMS, with the shipment details already filled in. Check
            them, then approve to create the enquiry.{' '}
            {summary.data?.scope === 'team' ? 'You are seeing the whole team.' : 'You are seeing your own drafts.'}
          </p>
        </div>
        <Button to="/automation/channels" variant="neutral">
          My channels
        </Button>
      </div>

      <div role="tablist" aria-label="Draft status" className="flex gap-1 overflow-x-auto border-b border-[var(--lcm-border)]">
        {BUCKETS.map((b) => {
          const active = b.code === bucket
          return (
            <button
              key={b.code}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setParam({ bucket: b.code, draft: null })}
              className={`lcm-transition -mb-px flex shrink-0 cursor-pointer items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-semibold ${
                active
                  ? 'border-[var(--lcm-primary)] text-[var(--lcm-primary-ink,var(--lcm-primary))]'
                  : 'border-transparent text-[var(--lcm-text-muted)] hover:text-[var(--lcm-text)]'
              }`}
            >
              {b.label}
              {counts[b.code] != null ? (
                <span className="min-w-[1.5rem] border border-[var(--lcm-border)] px-1 text-center text-xs tabular-nums">
                  {counts[b.code]}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>

      <div className="grid min-h-[60vh] gap-4 lg:grid-cols-[minmax(320px,2fr)_3fr]">
        <div
          role="tabpanel"
          aria-label={BUCKETS.find((b) => b.code === bucket)?.label}
          className={`min-w-0 border border-[var(--lcm-border)] bg-[var(--lcm-card)] ${draftId ? 'hidden lg:block' : ''}`}
        >
          <div className="flex flex-wrap gap-2 border-b border-[var(--lcm-border)] p-3">
            <label className="sr-only" htmlFor="inbox-search">
              Search drafts
            </label>
            <Input
              id="inbox-search"
              type="search"
              placeholder="Search client, route, commodity…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="min-w-0 flex-1"
            />
            {manager ? (
              <>
                <label className="sr-only" htmlFor="inbox-member">
                  Sales member
                </label>
                <Select id="inbox-member" value={salesUserId} onChange={(e) => setSalesUserId(e.target.value)} className="w-auto">
                  <option value="">Everyone</option>
                  {salesUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name || u.email}
                    </option>
                  ))}
                </Select>
              </>
            ) : null}
          </div>
          {list.isLoading ? (
            <div className="space-y-3 p-4" aria-busy="true">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : list.error ? (
            <div className="p-4">
              <Alert variant="danger" title="Could not load drafts">
                {apiErrorMessage(list.error)}
              </Alert>
            </div>
          ) : items.length === 0 ? (
            <div className="p-8 text-center text-sm text-[var(--lcm-text-muted)]">
              <p className="font-semibold text-[var(--lcm-text)]">Nothing here</p>
              <p className="mt-1">
                {bucket === 'pending'
                  ? 'New client enquiries arrive here once your channels are verified.'
                  : 'No drafts in this view.'}
              </p>
            </div>
          ) : (
            <>
              <ul className="divide-y divide-[var(--lcm-border)]" aria-live="polite">
                {items.map((d) => (
                  <DraftRow key={d.id} d={d} selected={d.id === draftId} onSelect={openDraft} />
                ))}
              </ul>
              {list.data?.hasMore ? (
                <div className="border-t border-[var(--lcm-border)] p-3 text-center">
                  <Button variant="ghost" onClick={() => setLimit((n) => n + PAGE)} disabled={list.isFetching}>
                    {list.isFetching ? 'Loading…' : 'Show more'}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </div>

        <div
          ref={panelRef}
          tabIndex={-1}
          className={`min-w-0 border border-[var(--lcm-border)] bg-[var(--lcm-card)] outline-none ${draftId ? '' : 'hidden lg:block'}`}
        >
          {draftId ? (
            <DraftReviewPanel
              key={draftId}
              draftId={draftId}
              onOpenDraft={openDraft}
              onClose={() => setParam({ draft: null })}
            />
          ) : (
            <div className="flex h-full min-h-[40vh] items-center justify-center p-8 text-center text-sm text-[var(--lcm-text-muted)]">
              Select a draft to review it.
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
