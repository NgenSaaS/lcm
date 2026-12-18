import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { FormField, RequiredLegend } from '../../components/forms/FormField'
import { ErrorSummary } from '../../components/forms/ErrorSummary'
import { FormActions } from '../../components/forms/FormActions'
import { useFormClients } from '../../hooks/useFormClients'
import { useAppStore } from '../../store/useAppStore'
import { buildQuickFormPayload, emptyQuickForm, validateQuickForm, QUICK_FORM_LABELS } from './quickEnquiryForm'

const MODES = [
  { value: 'sea', label: 'Sea' },
  { value: 'air', label: 'Air' },
  { value: 'road', label: 'Road' },
]
const DIRECTIONS = [
  { value: 'import', label: 'Import' },
  { value: 'export', label: 'Export' },
  { value: 'domestic', label: 'Domestic' },
]

/** Accessible single-choice button group (radio semantics). */
function ChoiceGroup({ id, legend, options, value, onChange, error, required }) {
  const msgId = error ? `${id}-msg` : undefined
  return (
    <fieldset id={id} tabIndex={-1} className="space-y-1" aria-describedby={msgId} aria-invalid={error ? true : undefined}>
      <legend className="app-form-label block text-xs font-semibold uppercase tracking-wide">
        {legend}
        {required ? (
          <>
            <span className="text-[var(--lcm-danger)]" aria-hidden>
              {' '}*
            </span>
            <span className="sr-only"> (required)</span>
          </>
        ) : null}
      </legend>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={legend}>
        {options.map((o) => {
          const active = value === o.value
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(o.value)}
              className={`lcm-btn lcm-transition min-h-10 min-w-[5.5rem] border px-4 py-2 text-sm font-semibold ${
                active
                  ? 'lcm-btn--primary border-[var(--lcm-primary)] bg-[var(--lcm-primary)] text-[var(--lcm-primary-contrast)]'
                  : 'border-[var(--lcm-border-strong)] bg-[var(--lcm-surface)] text-[var(--lcm-text)] hover:border-[var(--lcm-primary)]'
              }`}
            >
              {o.label}
            </button>
          )
        })}
      </div>
      {error ? (
        <p id={msgId} role="alert" className="text-xs font-medium text-[var(--lcm-danger)]">
          {error}
        </p>
      ) : null}
    </fieldset>
  )
}

/**
 * UX-03 — the short way to log an enquiry: customer, route, mode, cargo and ready date.
 * Everything else can be added later from the full form ("Add details").
 */
export function QuickEnquiryForm() {
  const navigate = useNavigate()
  const { clients } = useFormClients()
  const addEnquiry = useAppStore((s) => s.addEnquiry)
  const [form, setForm] = useState(emptyQuickForm)
  const [errors, setErrors] = useState({})
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const summaryRef = useRef(null)

  const clientOptions = useMemo(
    () =>
      [...clients]
        .map((c) => ({ value: c.id, label: c.companyName || c.clientName || c.name || c.email || c.id }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [clients],
  )

  function set(key, value) {
    const next = { ...form, [key]: value }
    setForm(next)
    // After the first save attempt, re-check as people type so messages clear once fixed.
    if (attempted) setErrors(validateQuickForm(next))
  }

  async function onSubmit(e) {
    e.preventDefault()
    // Guard against double clicks creating duplicate enquiries.
    if (savingRef.current) return
    const v = validateQuickForm(form)
    setErrors(v)
    setAttempted(true)
    if (Object.keys(v).length) {
      requestAnimationFrame(() => summaryRef.current?.focus())
      return
    }
    savingRef.current = true
    setSaving(true)
    try {
      const payload = buildQuickFormPayload(form, clients)
      const row = await addEnquiry({ ...payload, pricingByUser: {} })
      const code = row?.enquiryId || payload.enquiryId || ''
      toast.success(code ? `Enquiry ${code} created` : 'Enquiry created', {
        description: 'Add contacts, packages or documents whenever you are ready.',
        action: row?.id ? { label: 'Add details', onClick: () => navigate(`/enquiries/${row.id}/edit`) } : undefined,
      })
      navigate('/enquiries', { replace: true })
    } catch (err) {
      const d = err?.response?.data?.detail
      toast.error(typeof d === 'string' ? d : err?.message || 'Could not create enquiry')
      savingRef.current = false
      setSaving(false)
    }
  }

  return (
    <Card
      title="Quick enquiry"
      subtitle="The essentials in under a minute. You can add the rest later."
    >
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        <RequiredLegend />
        <ErrorSummary
          ref={summaryRef}
          errors={errors}
          labels={QUICK_FORM_LABELS}
          targets={{ commodity: 'cargo-desc-0', origin: 'quick-from', destination: 'quick-to' }}
        />
        <div className="grid gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <FormField label="Customer" htmlFor="clientId" required error={errors.clientId}>
              <Select id="clientId" value={form.clientId} onChange={(e) => set('clientId', e.target.value)}>
                <option value="">Choose a customer…</option>
                {clientOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </FormField>
            <p className="mt-1 text-xs text-[var(--lcm-text-muted)]">
              New customer?{' '}
              <Link className="font-semibold underline" to="/clients/new">
                Add them first
              </Link>
              .
            </p>
          </div>
          <FormField label="From (city)" htmlFor="quick-from" required error={errors.origin}>
            <Input
              id="quick-from"
              autoComplete="off"
              placeholder="e.g. Chennai"
              value={form.originCity}
              onChange={(e) => set('originCity', e.target.value)}
            />
          </FormField>
          <FormField label="To (city)" htmlFor="quick-to" required error={errors.destination}>
            <Input
              id="quick-to"
              autoComplete="off"
              placeholder="e.g. Rotterdam"
              value={form.destCity}
              onChange={(e) => set('destCity', e.target.value)}
            />
          </FormField>
          <ChoiceGroup
            id="serviceType"
            legend="Mode"
            options={MODES}
            value={form.serviceType}
            onChange={(v) => set('serviceType', v)}
            error={errors.serviceType}
            required
          />
          <ChoiceGroup
            id="shipmentType"
            legend="Direction"
            options={DIRECTIONS}
            value={form.shipmentType}
            onChange={(v) => set('shipmentType', v)}
            error={errors.shipmentType}
            required
          />
          <div className="md:col-span-2">
            <FormField
              label="What are they shipping?"
              htmlFor="cargo-desc-0"
              required
              error={errors.commodity}
              hint="Goods, quantity and rough weight, e.g. 12 pallets of auto parts, about 3 tonnes."
            >
              <Input
                id="cargo-desc-0"
                value={form.commodity}
                onChange={(e) => set('commodity', e.target.value)}
              />
            </FormField>
          </div>
          <FormField label="Cargo ready on" htmlFor="quick-ready" hint="Leave blank if the customer is not sure yet.">
            <Input id="quick-ready" type="date" value={form.readyDate} onChange={(e) => set('readyDate', e.target.value)} />
          </FormField>
        </div>
        <FormActions onCancel={() => navigate('/enquiries')} cancelLabel="Cancel">
          <Button type="submit" variant="primary" disabled={saving} data-testid="quick-enquiry-submit">
            {saving ? 'Creating…' : 'Create enquiry'}
          </Button>
        </FormActions>
      </form>
    </Card>
  )
}
