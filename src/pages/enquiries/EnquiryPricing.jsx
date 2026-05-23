import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { nanoid } from 'nanoid'
import { useAppStore } from '../../store/useAppStore'
import { isApiMode } from '../../services/apiMode'
import * as crmApi from '../../services/crmApi'
import { canEditEnquiryPricing, canPriceLineItem, collectPricingAssignmentUserIds } from '../../utils/permissions'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { FormField } from '../../components/forms/FormField'
import { LineItemRemoveButton } from '../../components/forms/LineItemRemoveButton'
import { Skeleton } from '../../components/ui/Skeleton'
import { toast } from 'sonner'
import { defaultPriceOptionLabel, getPricesForLine, relabelUserPriceRows } from './enquiryShared'

function newPriceRow(lineItem, index) {
  return {
    id: nanoid(),
    label: defaultPriceOptionLabel(index, lineItem?.description),
    amount: '',
    currency: 'USD',
  }
}

function buildDraftFromEnquiry(enquiry, userId, visibleLineItems) {
  const next = {}
  for (const li of visibleLineItems) {
    const existing = getPricesForLine(enquiry, userId, li.id)
    next[li.id] = existing.length
      ? existing.map((p, idx) => ({
          ...p,
          amount: String(p.amount),
          label: String(p.label || '').trim() || defaultPriceOptionLabel(idx, li.description),
        }))
      : [newPriceRow(li, 0)]
  }
  return next
}

function PricingFormSections({ enquiry, userId, enquiryInternalId, visibleLineItems, onDone }) {
  const updateEnquiry = useAppStore((s) => s.updateEnquiry)
  const [draft, setDraft] = useState(() => buildDraftFromEnquiry(enquiry, userId, visibleLineItems))

  function setRows(lineItemId, rows) {
    setDraft((d) => ({ ...d, [lineItemId]: rows }))
  }

  function addPriceRow(lineItem) {
    const rows = draft[lineItem.id] || []
    setRows(lineItem.id, [...rows, newPriceRow(lineItem, rows.length)])
  }

  function updatePriceRow(lineItemId, idx, key, value) {
    const rows = [...(draft[lineItemId] || [])]
    rows[idx] = { ...rows[idx], [key]: value }
    setRows(lineItemId, rows)
  }

  function removePriceRow(lineItem, idx) {
    const filtered = (draft[lineItem.id] || []).filter((_, i) => i !== idx)
    const rows = filtered.length
      ? relabelUserPriceRows(filtered, lineItem.description)
      : [newPriceRow(lineItem, 0)]
    setRows(lineItem.id, rows)
  }

  function handleSave() {
    const pricingByUser = JSON.parse(JSON.stringify(enquiry.pricingByUser || {}))
    if (!pricingByUser[userId]) pricingByUser[userId] = {}

    for (const li of visibleLineItems) {
      const rows = draft[li.id] || []
      const cleaned = relabelUserPriceRows(
        rows.filter((r) => String(r.label || '').trim() || Number(r.amount) > 0),
        li.description,
      ).map((r) => ({
        id: r.id || nanoid(),
        label: String(r.label || '').trim(),
        amount: Number(r.amount) || 0,
        currency: r.currency || 'USD',
      }))
      pricingByUser[userId][li.id] = cleaned
    }

    void (async () => {
      try {
        await updateEnquiry(enquiryInternalId, { pricingByUser })
        toast.success('Pricing saved')
        onDone()
      } catch (e) {
        const d = e?.response?.data?.detail
        toast.error(typeof d === 'string' ? d : e?.message || 'Could not save pricing')
      }
    })()
  }

  if (!visibleLineItems.length) {
    return <p className="text-sm text-slate-600 dark:text-slate-400">No line items assigned to this pricing user for this enquiry.</p>
  }

  return (
    <>
      <div className="space-y-6">
        {visibleLineItems.map((li) => (
          <Card
            key={li.id}
            title={`Line: ${li.description || '(no description)'}`}
            subtitle={`Qty ${li.quantity}`}
            accent="from-emerald-500 to-blue-700"
          >
            <div className="space-y-3">
              {(draft[li.id] || [newPriceRow(li, 0)]).map((row, idx) => (
                <div
                  key={row.id || idx}
                  className="grid items-center gap-2 border border-slate-200 p-3 dark:border-slate-600 md:grid-cols-[auto_1fr_120px_80px_auto]"
                >
                  <span
                    className="flex h-10 min-w-[2.25rem] shrink-0 items-center justify-center border border-slate-200 bg-slate-50 px-2 text-xs font-bold tabular-nums text-[var(--color-va-blue)] dark:border-slate-600 dark:bg-slate-800"
                    title={`Option ${idx + 1}`}
                  >
                    {idx + 1}
                  </span>
                  <Input
                    placeholder={defaultPriceOptionLabel(idx, li.description)}
                    value={row.label}
                    onChange={(e) => updatePriceRow(li.id, idx, 'label', e.target.value)}
                  />
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Amount"
                    value={row.amount}
                    onChange={(e) => updatePriceRow(li.id, idx, 'amount', e.target.value)}
                  />
                  <Input value={row.currency || 'USD'} onChange={(e) => updatePriceRow(li.id, idx, 'currency', e.target.value)} />
                  <LineItemRemoveButton
                    title="Remove price option"
                    disabled={(draft[li.id] || []).length <= 1}
                    onClick={() => removePriceRow(li, idx)}
                  />
                </div>
              ))}
              <Button type="button" variant="outline" onClick={() => addPriceRow(li)}>
                Add price option
              </Button>
            </div>
          </Card>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="primary" onClick={handleSave}>
          Save pricing
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </>
  )
}

export function EnquiryPricing() {
  const { id } = useParams()
  const navigate = useNavigate()
  const authUser = useAppStore((s) => s.auth.user)
  const users = useAppStore((s) => s.users)
  const enquiry = useAppStore((s) => s.enquiries.find((e) => e.id === id))
  const upsertEnquiry = useAppStore((s) => s.upsertEnquiry)

  const [targetUserId, setTargetUserId] = useState('')
  const [hydrateStatus, setHydrateStatus] = useState('idle')

  useEffect(() => {
    if (!id) return
    if (!isApiMode()) {
      setHydrateStatus(enquiry ? 'ready' : 'missing')
      return
    }

    let cancelled = false

    if (enquiry && Array.isArray(enquiry.lineItems)) {
      setHydrateStatus('ready')
      return () => {
        cancelled = true
      }
    }

    setHydrateStatus('loading')
    void (async () => {
      try {
        const row = await crmApi.apiFetchEnquiry(id)
        if (cancelled) return
        upsertEnquiry(row)
        setHydrateStatus('ready')
      } catch (e) {
        if (cancelled) return
        const d = e?.response?.data?.detail
        toast.error(typeof d === 'string' ? d : e?.message || 'Enquiry not found')
        setHydrateStatus('missing')
      }
    })()

    return () => {
      cancelled = true
    }
  }, [id, enquiry, upsertEnquiry])

  useEffect(() => {
    if (hydrateStatus === 'missing') navigate('/enquiries', { replace: true })
  }, [hydrateStatus, navigate])

  const assigneeIds = useMemo(() => (enquiry ? collectPricingAssignmentUserIds(enquiry) : []), [enquiry])

  const assignees = useMemo(
    () => assigneeIds.map((uid) => users.find((u) => u.id === uid)).filter(Boolean),
    [assigneeIds, users],
  )

  const effectiveUserId = useMemo(() => {
    if (authUser?.role === 'admin' || authUser?.role === 'boss') return targetUserId || assignees[0]?.id || ''
    return authUser?.id || ''
  }, [authUser, targetUserId, assignees])

  const visibleLineItems = useMemo(() => {
    const lines = enquiry?.lineItems || []
    const uid = effectiveUserId
    if (!enquiry || !uid) return []
    return lines.filter((li) => canPriceLineItem(enquiry, uid, li.id))
  }, [enquiry, effectiveUserId])

  if (hydrateStatus === 'loading' || (hydrateStatus === 'idle' && isApiMode() && !enquiry)) {
    return (
      <div className="app-page space-y-6">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-64 w-full max-w-3xl" />
      </div>
    )
  }

  if (!enquiry || !authUser) {
    return null
  }

  if (!canEditEnquiryPricing(authUser.role, enquiry, authUser.id)) {
    return (
      <div className="space-y-4">
        <p className="text-slate-600 dark:text-slate-400">You cannot add pricing for this enquiry.</p>
        <Button type="button" variant="ghost" onClick={() => navigate('/enquiries')}>
          Back to list
        </Button>
      </div>
    )
  }

  return (
    <div className="app-page space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Line-item pricing</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Enquiry {enquiry.enquiryId} — add one or more price options per line (your team&apos;s view).
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={() => navigate('/enquiries')}>
          Back to list
        </Button>
      </div>

      {authUser.role === 'admin' || authUser.role === 'boss' ? (
        <Card
          title="Pricing user"
          subtitle="Admins and management can edit pricing on behalf of an assigned pricing user"
          accent="from-violet-500 to-slate-700"
        >
          <FormField label="User" htmlFor="pu">
            <select
              id="pu"
              className="w-full max-w-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800"
              value={targetUserId || assignees[0]?.id || ''}
              onChange={(e) => setTargetUserId(e.target.value)}
            >
              <option value="">Select…</option>
              {assignees.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.email})
                </option>
              ))}
            </select>
          </FormField>
          {!assignees.length ? (
            <p className="mt-2 text-sm text-amber-700">Assign pricing users on the enquiry (enquiry-level or per line) first.</p>
          ) : null}
        </Card>
      ) : null}

      {effectiveUserId ? (
        <PricingFormSections
          key={`${enquiry.id}-${effectiveUserId}-${visibleLineItems.map((l) => l.id).join(',')}`}
          enquiry={enquiry}
          userId={effectiveUserId}
          enquiryInternalId={id}
          visibleLineItems={visibleLineItems}
          onDone={() => navigate('/enquiries', { replace: true })}
        />
      ) : (
        <p className="text-sm text-slate-600 dark:text-slate-400">Select a pricing user above to load line items.</p>
      )}
    </div>
  )
}
