import { useEffect, useId, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Alert } from '../../components/ui/Alert'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { Select } from '../../components/ui/Select'
import { Skeleton } from '../../components/ui/Skeleton'
import { Textarea } from '../../components/ui/Textarea'
import {
  apiApproveDraft,
  apiGetDraft,
  apiRejectDraft,
  apiRequestClarification,
  apiSaveDraft,
} from '../../services/automationApi'
import {
  CHANNEL_LABELS,
  CLASSIFICATION_LABELS,
  FIELD_GROUPS,
  OPEN_STATUSES,
  STATUS_META,
  apiErrorMessage,
  confidenceTone,
  dateInputType,
  fieldLabel,
  formatConfidence,
  formatWhen,
  fromFormValues,
  isConflict,
  missingMandatory,
  toFormValues,
} from './automationShared'

const LOW_FIELD_CONFIDENCE = 0.7

function Field({ field, value, onChange, error, confidence, readOnly, idPrefix }) {
  const id = `${idPrefix}-${field.key}`
  const low = confidence != null && confidence < LOW_FIELD_CONFIDENCE && value
  const describedBy = error ? `${id}-err` : low ? `${id}-conf` : undefined
  const common = {
    id,
    value,
    disabled: readOnly,
    error,
    'aria-describedby': describedBy,
    onChange: (e) => onChange(field.key, e.target.value),
  }
  let control
  if (field.type === 'select') {
    control = (
      <Select {...common}>
        <option value="">—</option>
        {field.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
        {value && !field.options.some((o) => o.value === value) ? <option value={value}>{value}</option> : null}
      </Select>
    )
  } else if (field.type === 'textarea') {
    control = <Textarea rows={2} {...common} />
  } else {
    control = (
      <Input
        {...common}
        type={field.type === 'date' ? dateInputType(value) : 'text'}
        inputMode={field.type === 'number' || field.type === 'integer' ? 'decimal' : undefined}
        maxLength={field.maxLength}
      />
    )
  }
  return (
    <div className={field.type === 'textarea' ? 'sm:col-span-2' : ''}>
      <label htmlFor={id} className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[var(--lcm-text-muted)]">
        {field.label}
        {field.mandatory ? (
          <span className="text-[var(--lcm-danger)]" aria-hidden>
            *
          </span>
        ) : null}
        {confidence != null && value ? (
          <span className="ml-auto font-normal tabular-nums" title="Extraction confidence">
            {formatConfidence(confidence)}
          </span>
        ) : null}
      </label>
      {control}
      {error ? (
        <p id={`${id}-err`} className="mt-1 text-xs text-[var(--lcm-danger)]">
          {error}
        </p>
      ) : low ? (
        <p id={`${id}-conf`} className="mt-1 text-xs text-[var(--lcm-warning-ink)]">
          Low confidence — check against the message.
        </p>
      ) : null}
    </div>
  )
}

function ReasonDialog({ open, title, label, hint, confirmLabel, variant, required, onClose, onConfirm, busy }) {
  const [text, setText] = useState('')
  const id = useId()
  useEffect(() => {
    if (open) setText('')
  }, [open])
  return (
    <Modal open={open} title={title} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (required && !text.trim()) return
          onConfirm(text.trim())
        }}
      >
        <label htmlFor={id} className="block text-sm font-semibold">
          {label}
        </label>
        <Textarea id={id} rows={4} value={text} onChange={(e) => setText(e.target.value)} required={required} />
        {hint ? <p className="text-xs text-[var(--lcm-text-muted)]">{hint}</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant={variant} disabled={busy || (required && !text.trim())}>
            {busy ? 'Saving…' : confirmLabel}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/**
 * Review one enquiry draft: check what the AI extracted against the message, correct it, then
 * approve (creates the CRM enquiry), ask the client for missing details, or reject. Uses the
 * draft `version` for optimistic locking so two reviewers (or the auto-approval worker) can never
 * both act on the same draft.
 */
export function DraftReviewPanel({ draftId, onOpenDraft, onDecided, onClose }) {
  const queryClient = useQueryClient()
  const idPrefix = useId()
  const { data: draft, isLoading, error, refetch } = useQuery({
    queryKey: ['automation', 'draft', draftId],
    queryFn: () => apiGetDraft(draftId),
    enabled: Boolean(draftId),
  })
  const [values, setValues] = useState({})
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState(null)

  useEffect(() => {
    if (draft) {
      setValues(toFormValues(draft.extracted))
      setDirty(false)
    }
  }, [draft])

  const parsed = useMemo(() => fromFormValues(values, draft?.extracted || {}), [values, draft])
  const liveMissing = useMemo(() => missingMandatory(parsed.extracted), [parsed])
  const hasErrors = Object.keys(parsed.errors).length > 0
  const open = draft ? OPEN_STATUSES.includes(draft.status) : false
  const fieldConfidence = draft?.fieldConfidence || {}

  function onChange(key, v) {
    setValues((prev) => ({ ...prev, [key]: v }))
    setDirty(true)
  }

  async function afterChange(message) {
    toast.success(message)
    await queryClient.invalidateQueries({ queryKey: ['automation'] })
    onDecided?.()
  }

  async function run(action, fn, success) {
    setBusy(true)
    try {
      const res = await fn()
      await afterChange(typeof success === 'function' ? success(res) : success)
      setDialog(null)
      return res
    } catch (e) {
      if (isConflict(e)) {
        toast.error('Someone else changed this draft. The latest version has been loaded.')
        setDialog(null)
        await refetch()
      } else {
        toast.error(apiErrorMessage(e, `Could not ${action}`))
      }
      return null
    } finally {
      setBusy(false)
    }
  }

  if (!draftId) return null
  if (isLoading) {
    return (
      <div className="space-y-3 p-4" aria-busy="true">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }
  if (error || !draft) {
    return (
      <div className="p-4">
        <Alert variant="danger" title="Draft unavailable">
          {apiErrorMessage(error, 'This draft could not be loaded.')}
        </Alert>
      </div>
    )
  }

  const status = STATUS_META[draft.status] || { label: draft.status, tone: 'neutral' }
  const save = () =>
    run('save', () => apiSaveDraft(draft.id, { version: draft.version, extracted: parsed.extracted }), 'Changes saved')
  const approve = () =>
    run(
      'approve',
      () =>
        apiApproveDraft(draft.id, {
          version: draft.version,
          extracted: dirty ? parsed.extracted : undefined,
        }),
      'Enquiry created',
    )

  return (
    <section aria-labelledby={`${idPrefix}-title`} className="flex min-h-0 flex-col">
      <header className="border-b border-[var(--lcm-border)] p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 id={`${idPrefix}-title`} className="truncate text-lg font-bold">
              {draft.clientName || 'Unknown client'}
            </h2>
            <p className="text-xs text-[var(--lcm-text-muted)]">
              {CHANNEL_LABELS[draft.channel] || draft.channel || 'Manual'} · received {formatWhen(draft.createdAt)}
              {draft.salesUserName ? ` · ${draft.salesUserName}` : ''}
            </p>
          </div>
          {onClose ? (
            <Button variant="ghost" className="!px-2 !py-1 lg:hidden" onClick={onClose}>
              Back to list
            </Button>
          ) : null}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Badge tone={status.tone}>{status.label}</Badge>
          {draft.classification ? (
            <Badge>{CLASSIFICATION_LABELS[draft.classification] || draft.classification}</Badge>
          ) : null}
          <Badge tone={confidenceTone(draft.confidence)}>Confidence {formatConfidence(draft.confidence)}</Badge>
          {draft.approvalMode === 'auto' ? <Badge tone="violet">Auto-approved by policy</Badge> : null}
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {draft.duplicateOfDraftId ? (
          <Alert variant="warning" title="Possible duplicate">
            This looks like an enquiry you already have.{' '}
            <button
              type="button"
              className="cursor-pointer font-semibold underline"
              onClick={() => onOpenDraft?.(draft.duplicateOfDraftId)}
            >
              Open the original draft
            </button>
            . Reject this one if it is the same shipment.
          </Alert>
        ) : null}
        {draft.enquiryId ? (
          <Alert variant="success" title="Enquiry created">
            <Button to={`/enquiries/${encodeURIComponent(draft.enquiryId)}`} variant="outline" className="mt-1 !py-1">
              Open enquiry
            </Button>
          </Alert>
        ) : null}
        {open && liveMissing.length ? (
          <Alert variant="info" title="Missing details">
            {liveMissing.map(fieldLabel).join(', ')}. Fill them in, or contact the client and mark the draft as needing clarification.
          </Alert>
        ) : null}
        {draft.extracted?.summary ? (
          <p className="border-l-4 border-[var(--lcm-primary)] bg-[var(--lcm-primary-soft)] px-3 py-2 text-sm">
            {draft.extracted.summary}
          </p>
        ) : null}

        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!hasErrors) void save()
          }}
          className="space-y-5"
          aria-label="Extracted enquiry details"
        >
          {FIELD_GROUPS.map((g) => (
            <fieldset key={g.title} className="space-y-2">
              <legend className="mb-1 text-xs font-bold uppercase tracking-wider text-[var(--lcm-text-muted)]">
                {g.title}
              </legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {g.fields.map((f) => (
                  <Field
                    key={f.key}
                    field={f}
                    idPrefix={idPrefix}
                    value={values[f.key] ?? ''}
                    onChange={onChange}
                    error={parsed.errors[f.key]}
                    confidence={fieldConfidence[f.key]}
                    readOnly={!open || busy}
                  />
                ))}
              </div>
            </fieldset>
          ))}
          {open ? (
            <div className="sticky bottom-0 -mx-4 flex flex-wrap gap-2 border-t border-[var(--lcm-border)] bg-[var(--lcm-card)] px-4 py-3">
              <Button
                variant="primary"
                onClick={() => void approve()}
                disabled={busy || hasErrors}
                data-testid="draft-approve"
              >
                Approve &amp; create enquiry
              </Button>
              <Button type="submit" variant="outline" disabled={busy || !dirty || hasErrors}>
                Save changes
              </Button>
              <Button variant="neutral" onClick={() => setDialog('clarify')} disabled={busy}>
                Needs clarification
              </Button>
              <Button variant="danger" onClick={() => setDialog('reject')} disabled={busy} className="ml-auto">
                Reject
              </Button>
            </div>
          ) : null}
        </form>

        {draft.history?.length ? (
          <section aria-labelledby={`${idPrefix}-hist`}>
            <h3 id={`${idPrefix}-hist`} className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--lcm-text-muted)]">
              History
            </h3>
            <ol className="space-y-2 border-l-2 border-[var(--lcm-border)] pl-3 text-sm">
              {draft.history.map((h, i) => (
                <li key={`${h.at}-${i}`}>
                  <span className="font-medium">{h.action.replace(/_/g, ' ')}</span>
                  {h.toStatus ? ` → ${STATUS_META[h.toStatus]?.label || h.toStatus}` : ''}
                  <span className="block text-xs text-[var(--lcm-text-muted)]">
                    {h.actorName || (h.actorKind === 'system' ? 'System' : h.actorKind)} · {formatWhen(h.at)}
                    {h.detail?.reason || h.detail?.message ? ` · “${h.detail.reason || h.detail.message}”` : ''}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        ) : null}
      </div>

      <ReasonDialog
        open={dialog === 'reject'}
        title="Reject draft"
        label="Reason (optional)"
        hint="Rejected drafts never become enquiries. The reason is kept in the history."
        confirmLabel="Reject draft"
        variant="danger"
        busy={busy}
        onClose={() => setDialog(null)}
        onConfirm={(reason) =>
          run('reject', () => apiRejectDraft(draft.id, { version: draft.version, reason: reason || undefined }), 'Draft rejected')
        }
      />
      <ReasonDialog
        open={dialog === 'clarify'}
        title="Mark as needs clarification"
        label="What is missing or unclear?"
        hint="This is an internal note: the client is not contacted automatically. The draft is kept out of auto-approval until you approve or reject it."
        confirmLabel="Save note"
        variant="primary"
        required
        busy={busy}
        onClose={() => setDialog(null)}
        onConfirm={(message) =>
          run('update', () => apiRequestClarification(draft.id, { version: draft.version, message }), 'Marked as needs clarification')
        }
      />
    </section>
  )
}
