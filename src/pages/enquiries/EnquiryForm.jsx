import { useMemo, useRef, useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { Textarea } from '../../components/ui/Textarea'
import { FormField, FieldConfidenceContext, RequiredLegend } from '../../components/forms/FormField'
import { ErrorSummary } from '../../components/forms/ErrorSummary'
import { FormActions } from '../../components/forms/FormActions'
import { Card } from '../../components/ui/Card'
import { useLocationRegistry } from '../../hooks/useLocationRegistry'
import {
  getMergedCountries,
  getMergedCitiesForCountry,
  getMergedStatesForCountry,
  getPortCodeOptions,
} from '../../services/locationRegistry'
import { useAppStore } from '../../store/useAppStore'
import { useFormClients } from '../../hooks/useFormClients'
import {
  validateEnquiry,
  buildEnquiryPayload,
  cloneForm,
  CUSTOMER_TYPES,
  INCOTERMS,
  STATUS_OPTIONS,
  PRIORITY_OPTIONS,
  SOURCE_OPTIONS,
  sourceLabel,
  SEA_CONTAINER_TYPES,
  modeOptionsForService,
  syncFormPricingLines,
} from './enquiryShared'
import {
  ENQUIRY_TEMPLATE_OPTIONS,
  getServiceShipmentForTemplate,
  getTemplateUi,
  SALES_CHANNEL_OPTIONS,
} from './enquiryTemplateConfig'
import { EnquiryCargoDetailsCard } from './EnquiryCargoDetailsCard'
import { FreightPricingLineItemsSection, FreightPricingTeamSection } from './FreightPricingSections'
import { validateGstin } from '../../utils/complianceIds'
import { apiValidateComplianceIds } from '../../services/crmApi'
import { isApiMode } from '../../services/apiMode'
import { selectEnabledModules } from '../../utils/authSession'
import { isModuleEnabled } from '../../utils/tenantModules'
import { toast } from 'sonner'

export function EnquiryForm({
  defaultValues,
  /** Controlled enquiry state (used with FreightDesk create flow). */
  form: controlledForm,
  setForm: controlledSetForm,
  /** When controlled, called from Reset to restore initial blank enquiry. */
  onControlledReset,
  showPageHeader = true,
  onSubmitRecord,
  submitLabel,
  title,
  subtitle,
  accent,
  listPath = '/enquiries',
  isCreate: isCreateProp,
  confidenceByField,
  submitTestId,
  /** Short status shown in the save bar, e.g. draft autosave time. */
  draftStatus = null,
}) {
  const navigate = useNavigate()
  const isCreate = isCreateProp ?? submitLabel === 'Create enquiry'
  const { clients, ensureClient } = useFormClients()
  const users = useAppStore((s) => s.users)
  const isControlled = controlledForm != null && controlledSetForm != null
  const salesOwnerUsers = useMemo(
    () =>
      [...users]
        .filter((u) => u.role === 'sales' || u.role === 'admin' || u.role === 'boss')
        .sort((a, b) => (a.name || '').localeCompare(b.name || '')),
    [users],
  )
  const pricingUsers = useMemo(() => users.filter((u) => u.role === 'pricing'), [users])
  const { refresh, version } = useLocationRegistry()
  const countries = useMemo(() => getMergedCountries(), [version])
  const snapshotRef = useRef(cloneForm(defaultValues))
  const [internalForm, setInternalForm] = useState(() => cloneForm(defaultValues))
  const form = isControlled ? controlledForm : internalForm
  const setForm = isControlled ? controlledSetForm : setInternalForm
  const [errors, setErrors] = useState({})
  const [submitAttempted, setSubmitAttempted] = useState(false)
  const errorSummaryRef = useRef(null)
  const enabledModules = useAppStore(selectEnabledModules)
  const toolkitOn = isModuleEnabled(enabledModules, 'compliance_toolkit')
  const gstHint = toolkitOn ? validateGstin(form.gstTaxId) : null
  const dgActive = toolkitOn && form.dangerousGoods === 'yes'
  const dgWarnings = dgActive
    ? [
        !String(form.unNumber || '').trim() ? 'UN number is recommended when dangerous goods are declared' : null,
        !String(form.imoClass || '').trim()
          ? 'IMO / IATA class is recommended when dangerous goods are declared'
          : null,
        'Attach MSDS before handoff to customs partner',
      ].filter(Boolean)
    : []

  useEffect(() => {
    if (!isControlled) snapshotRef.current = cloneForm(defaultValues)
  }, [defaultValues, isControlled])

  const templateUi = useMemo(() => getTemplateUi(form.enquiryTemplate || 'others'), [form.enquiryTemplate])
  const showAir = form.serviceType === 'air' || form.serviceType === 'multimodal'
  const showSea = form.serviceType === 'sea' || form.serviceType === 'multimodal'
  const showRoad = form.serviceType === 'road' || form.serviceType === 'multimodal'

  const countryOptions = useMemo(() => {
    const base = countries.map((c) => ({ value: c.code, label: `${c.name} (${c.code})` }))
    const extra = new Set()
    if (form.originCountry && !base.some((o) => o.value === form.originCountry)) extra.add(form.originCountry)
    if (form.destCountry && !base.some((o) => o.value === form.destCountry)) extra.add(form.destCountry)
    const prepend = [...extra].map((v) => ({ value: v, label: `${v} (saved)` }))
    return [...prepend, ...base]
  }, [countries, form.originCountry, form.destCountry])

  const originStateOptions = useMemo(() => {
    const base = getMergedStatesForCountry(form.originCountry).map((s) => ({ value: s.name, label: s.name }))
    if (form.originState && !base.some((o) => o.value === form.originState)) {
      return [{ value: form.originState, label: `${form.originState} (saved)` }, ...base]
    }
    return base
  }, [form.originCountry, form.originState, version])
  const destStateOptions = useMemo(() => {
    const base = getMergedStatesForCountry(form.destCountry).map((s) => ({ value: s.name, label: s.name }))
    if (form.destState && !base.some((o) => o.value === form.destState)) {
      return [{ value: form.destState, label: `${form.destState} (saved)` }, ...base]
    }
    return base
  }, [form.destCountry, form.destState, version])

  const originCitySuggestions = useMemo(
    () => getMergedCitiesForCountry(form.originCountry),
    [form.originCountry, version],
  )
  const destCitySuggestions = useMemo(
    () => getMergedCitiesForCountry(form.destCountry),
    [form.destCountry, version],
  )

  const originPortOpts = useMemo(() => {
    const base = getPortCodeOptions(form.originCountry, form.serviceType)
    if (form.originPortCode && !base.some((o) => o.value === form.originPortCode)) {
      return [{ value: form.originPortCode, label: `${form.originPortCode} (saved)`, kind: 'custom' }, ...base]
    }
    return base
  }, [form.originCountry, form.originPortCode, form.serviceType, version])
  const destPortOpts = useMemo(() => {
    const base = getPortCodeOptions(form.destCountry, form.serviceType)
    if (form.destPortCode && !base.some((o) => o.value === form.destPortCode)) {
      return [{ value: form.destPortCode, label: `${form.destPortCode} (saved)`, kind: 'custom' }, ...base]
    }
    return base
  }, [form.destCountry, form.destPortCode, form.serviceType, version])

  const seaContainerOptions = useMemo(() => {
    const v = form.seaContainerType
    if (v && !SEA_CONTAINER_TYPES.some((t) => t.value === v)) {
      return [{ value: v, label: `${v} (saved)` }, ...SEA_CONTAINER_TYPES]
    }
    return SEA_CONTAINER_TYPES
  }, [form.seaContainerType])

  function setField(key, value) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  // After the first failed save, re-check as people type so messages clear once fixed.
  useEffect(() => {
    if (!submitAttempted) return
    setErrors(validateEnquiry(syncFormPricingLines(form)))
  }, [form, submitAttempted])

  function setEnquiryTemplate(templateId) {
    const { serviceType, shipmentType } = getServiceShipmentForTemplate(templateId)
    setForm((f) => {
      const opts = modeOptionsForService(serviceType)
      let nextMode = f.modeType
      if (!opts.includes(nextMode)) nextMode = opts[0] || ''
      let seaLoadType = f.seaLoadType
      if (serviceType === 'sea' && nextMode === 'Break-bulk') seaLoadType = 'Break-bulk'
      else if (seaLoadType === 'Break-bulk' && nextMode !== 'Break-bulk') seaLoadType = 'FCL'
      return {
        ...f,
        enquiryTemplate: templateId,
        serviceType,
        shipmentType,
        modeType: nextMode,
        seaLoadType,
        currency: templateId === 'others' ? f.currency : 'USD',
      }
    })
  }

  function setOriginCountry(v) {
    setForm((f) => {
      if (f.originCountry === v) return { ...f, originCountry: v }
      return { ...f, originCountry: v, originState: '', originCity: '', originPortCode: '' }
    })
  }

  function setDestCountry(v) {
    setForm((f) => {
      if (f.destCountry === v) return { ...f, destCountry: v }
      return { ...f, destCountry: v, destState: '', destCity: '', destPortCode: '' }
    })
  }

  const locationCtx = useMemo(
    () => ({
      countryOptions,
      originStateOptions,
      destStateOptions,
      originCitySuggestions,
      destCitySuggestions,
      originPortOpts,
      destPortOpts,
      setOriginCountry,
      setDestCountry,
      refresh,
    }),
    [
      countryOptions,
      originStateOptions,
      destStateOptions,
      originCitySuggestions,
      destCitySuggestions,
      originPortOpts,
      destPortOpts,
      refresh,
    ],
  )

  async function onClientChange(clientId) {
    if (!clientId) {
      setForm((f) => ({ ...f, clientId: '' }))
      return
    }
    const c = (await ensureClient(clientId)) || clients.find((x) => x.id === clientId)
    if (!c) return
    setForm((f) => ({
      ...f,
      clientId,
      customerCompanyName: f.customerCompanyName || c.companyName || c.clientName || '',
      contactPerson: f.contactPerson || c.contactPersonName || c.contactPerson || '',
      contactEmail: f.contactEmail || c.email || c.contactPersonEmail || '',
      contactPhone: f.contactPhone || c.phone || '',
      gstTaxId: f.gstTaxId || c.gstTaxId || '',
    }))
  }

  async function handleSubmit(e) {
    e.preventDefault()
    const syncedForm = syncFormPricingLines(isCreate ? { ...form, status: 'New' } : form)
    if (isControlled) {
      setForm(syncedForm)
    } else {
      setInternalForm(syncedForm)
    }
    const v = validateEnquiry(syncedForm)
    setErrors(v)
    setSubmitAttempted(true)
    if (Object.keys(v).length) {
      // Bring the list of problems into view instead of failing silently at the bottom.
      requestAnimationFrame(() => {
        const el = errorSummaryRef.current
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' })
          el.focus({ preventScroll: true })
        }
      })
      return
    }
    if (toolkitOn && isApiMode() && syncedForm.gstTaxId) {
      try {
        const res = await apiValidateComplianceIds({ gstin: syncedForm.gstTaxId })
        if (res?.blocksSave) {
          toast.error(res.gstin?.message || 'Fix GSTIN before saving')
          return
        }
        if (!res?.gstin?.ok) toast.warning(res.gstin?.message || 'GSTIN looks invalid')
      } catch {
        /* soft */
      }
    }
    if (toolkitOn && syncedForm.dangerousGoods === 'yes') {
      if (!String(syncedForm.unNumber || '').trim() || !String(syncedForm.imoClass || '').trim()) {
        toast.warning('Dangerous goods: add the UN number and hazard class if you have them, and attach the safety data sheet (MSDS)')
      }
    }
    onSubmitRecord(buildEnquiryPayload(syncedForm))
  }

  function reset() {
    if (isControlled && onControlledReset) {
      onControlledReset()
      setErrors({})
      setSubmitAttempted(false)
      return
    }
    setInternalForm(cloneForm(snapshotRef.current))
    setErrors({})
    setSubmitAttempted(false)
  }

  const sectionAccent = 'from-[var(--color-va-blue)] to-slate-700'
  const fdCardTone = 'freight'
  const rootClass = 'space-y-6'
  const sec = { compliance: 4, mode: 5, timeline: 6, commercial: 7, attachments: 8, internal: 9, linkages: 10 }

  return (
    <FieldConfidenceContext.Provider value={confidenceByField || null}>
    <div className={rootClass}>
      {showPageHeader ? (
        <div className="border-b border-slate-200 pb-5 dark:border-slate-700">
          <div className={`h-1 w-24 bg-gradient-to-r ${accent || 'from-[var(--color-va-blue)] to-slate-600'} rounded-none`} aria-hidden />
          <h2 className="mt-4 text-xl font-bold tracking-tight text-slate-900 dark:text-white">{title}</h2>
          {subtitle ? <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{subtitle}</p> : null}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-6" noValidate>
        <RequiredLegend />
        <ErrorSummary
          ref={errorSummaryRef}
          errors={errors}
          labels={{ clientId: 'Client', commodityDescription: 'Cargo description', lineItems: 'Pricing line items' }}
          targets={{ commodityDescription: 'cargo-desc-0', lineItems: 'pricing-desc-0' }}
        />
        <Card tone={fdCardTone} title="1. Basic details" subtitle="Who, when and how urgent" accent={sectionAccent}>
          <div className="grid gap-4 md:grid-cols-2">
            <FormField label="Enquiry template" htmlFor="enquiryTemplate" hint="Pick the closest match. It pre-fills the service and shipment type.">
              <Select
                id="enquiryTemplate"
                value={form.enquiryTemplate || 'others'}
                onChange={(e) => setEnquiryTemplate(e.target.value)}
              >
                {ENQUIRY_TEMPLATE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </FormField>
            <div className="hidden md:block" aria-hidden />
            <FormField label={templateUi.enquiryRefLabel} htmlFor="enquiryId" hint="Leave blank and we number it for you.">
              <Input id="enquiryId" value={form.enquiryId} onChange={(e) => setField('enquiryId', e.target.value)} />
            </FormField>
            <FormField label={templateUi.enquiryDateLabel} htmlFor="inquiryDate">
              <Input id="inquiryDate" type="date" value={form.inquiryDate} onChange={(e) => setField('inquiryDate', e.target.value)} />
            </FormField>
            {templateUi.incotermsFirst ? (
              <FormField label="Incoterms" htmlFor="incoterms">
                <Select id="incoterms" value={form.incoterms} onChange={(e) => setField('incoterms', e.target.value)}>
                  <option value="">Select…</option>
                  {INCOTERMS.map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </Select>
              </FormField>
            ) : null}
            {templateUi.incotermsFirst ? <div className="hidden md:block" aria-hidden /> : null}
            {!templateUi.incotermsFirst ? (
              <FormField label="Incoterms" htmlFor="incoterms">
                <Select id="incoterms" value={form.incoterms} onChange={(e) => setField('incoterms', e.target.value)}>
                  <option value="">Select…</option>
                  {INCOTERMS.map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </Select>
              </FormField>
            ) : null}
            <FormField label="Sales channel" htmlFor="salesChannel" hint="Was this a direct sales lead or a corporate account?">
              <Select id="salesChannel" value={form.salesChannel || ''} onChange={(e) => setField('salesChannel', e.target.value)}>
                {SALES_CHANNEL_OPTIONS.map((o) => (
                  <option key={o.value || 'none'} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Priority / urgency" htmlFor="priority">
              <Select id="priority" value={form.priority} onChange={(e) => setField('priority', e.target.value)}>
                {PRIORITY_OPTIONS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </Select>
            </FormField>
            {!isCreate ? (
              <FormField label="Status" htmlFor="status">
                <Select id="status" value={form.status} onChange={(e) => setField('status', e.target.value)}>
                  {STATUS_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
              </FormField>
            ) : null}
            <FormField label="Lead source" htmlFor="source">
              <Select id="source" value={form.source} onChange={(e) => setField('source', e.target.value)}>
                {SOURCE_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {sourceLabel(s)}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
        </Card>

        <EnquiryCargoDetailsCard
          sectionNum={2}
          form={form}
          setForm={setForm}
          templateUi={templateUi}
          sectionAccent={sectionAccent}
          setField={setField}
          locationCtx={locationCtx}
          errors={errors}
        />

        <Card
          tone={fdCardTone}
          title="3. Customer & contact"
          subtitle="Company and tax details"
          accent={sectionAccent}
        >
          <div className="grid gap-4 md:grid-cols-2">
            <FormField label="Client" htmlFor="clientId" error={errors.clientId} required>
              <Select
                id="clientId"
                value={form.clientId}
                onChange={(e) => void onClientChange(e.target.value)}
                error={errors.clientId}
              >
                <option value="">Select client…</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.companyName || c.clientName}
                  </option>
                ))}
              </Select>
            </FormField>
            {!isCreate ? (
              <>
                <FormField label="Customer name (company)" htmlFor="customerCompanyName">
                  <Input
                    id="customerCompanyName"
                    value={form.customerCompanyName}
                    onChange={(e) => setField('customerCompanyName', e.target.value)}
                  />
                </FormField>
                <FormField label="Contact person" htmlFor="contactPerson">
                  <Input id="contactPerson" value={form.contactPerson} onChange={(e) => setField('contactPerson', e.target.value)} />
                </FormField>
                <FormField label="Email" htmlFor="contactEmail">
                  <Input
                    id="contactEmail"
                    type="email"
                    value={form.contactEmail}
                    onChange={(e) => setField('contactEmail', e.target.value)}
                  />
                </FormField>
                <FormField label="Phone" htmlFor="contactPhone">
                  <Input id="contactPhone" value={form.contactPhone} onChange={(e) => setField('contactPhone', e.target.value)} />
                </FormField>
                <FormField label="GST / Tax ID" htmlFor="gstTaxId">
                  <Input id="gstTaxId" value={form.gstTaxId} onChange={(e) => setField('gstTaxId', e.target.value)} />
                  {gstHint && !gstHint.ok ? (
                    <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">{gstHint.message}</p>
                  ) : null}
                </FormField>
              </>
            ) : null}
            <FormField label="Customer type" htmlFor="customerType">
              <Select id="customerType" value={form.customerType} onChange={(e) => setField('customerType', e.target.value)}>
                {CUSTOMER_TYPES.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
          {clients.length === 0 ? (
            <p className="mt-3 text-sm text-amber-700 dark:text-amber-300">No clients yet — create a client first.</p>
          ) : null}
          {isCreate ? (
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              Company name, contact, email, phone, and GST/Tax ID are copied from the selected client on save.
            </p>
          ) : null}
        </Card>

        <Card
          tone={fdCardTone}
          title={`${sec.compliance}. Special handling & compliance`}
          subtitle="Insurance and customs clearance (origin/destination) are controlled from Additional services in Cargo details — the two always match."
          accent={sectionAccent}
        >
          <div className="grid gap-4 md:grid-cols-2">
            <FormField label="Dangerous goods (DG)" htmlFor="dangerousGoods">
              <Select id="dangerousGoods" value={form.dangerousGoods} onChange={(e) => setField('dangerousGoods', e.target.value)}>
                <option value="no">No</option>
                <option value="yes">Yes</option>
              </Select>
            </FormField>
            <FormField label="UN number" htmlFor="unNumber">
              <Input id="unNumber" value={form.unNumber} onChange={(e) => setField('unNumber', e.target.value)} />
            </FormField>
            <FormField label="IMO / IATA class" htmlFor="imoClass">
              <Input id="imoClass" value={form.imoClass} onChange={(e) => setField('imoClass', e.target.value)} />
            </FormField>
            <FormField label="Temperature control" htmlFor="tempControlRequired">
              <Select
                id="tempControlRequired"
                value={form.tempControlRequired}
                onChange={(e) => setField('tempControlRequired', e.target.value)}
              >
                <option value="no">No</option>
                <option value="yes">Yes</option>
              </Select>
            </FormField>
            <FormField label="Temp. range (e.g. 2–8°C)" htmlFor="tempRange">
              <Input id="tempRange" value={form.tempRange} onChange={(e) => setField('tempRange', e.target.value)} />
            </FormField>
            <div className="md:col-span-2">
              <FormField label="Special instructions" htmlFor="specialHandling">
                <Textarea id="specialHandling" rows={2} value={form.specialHandling} onChange={(e) => setField('specialHandling', e.target.value)} />
              </FormField>
            </div>
          </div>
          {dgWarnings.length ? (
            <ul className="mt-3 list-disc space-y-1 border border-amber-200 bg-amber-50/80 p-3 pl-8 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
              {dgWarnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          ) : null}
        </Card>

        {(showAir || showSea || showRoad) && (
          <Card tone={fdCardTone} title={`${sec.mode}. Mode-specific details`} subtitle="Shown based on service type" accent={sectionAccent}>
            {showAir ? (
              <div className="mb-8 border-b border-slate-200 pb-6 dark:border-slate-700">
                <p className="mb-3 text-sm font-semibold text-slate-800 dark:text-slate-100">Air freight</p>
                <div className="grid gap-4 md:grid-cols-2">
                  <FormField label="Chargeable weight (kg)" htmlFor="airChargeableWeightKg">
                    <Input
                      id="airChargeableWeightKg"
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.airChargeableWeightKg}
                      onChange={(e) => setField('airChargeableWeightKg', e.target.value)}
                    />
                  </FormField>
                  <FormField label="Preferred airline" htmlFor="airPreferredAirline">
                    <Input id="airPreferredAirline" value={form.airPreferredAirline} onChange={(e) => setField('airPreferredAirline', e.target.value)} />
                  </FormField>
                  <FormField label="Transit time requirement" htmlFor="airTransitTimeReq">
                    <Input id="airTransitTimeReq" value={form.airTransitTimeReq} onChange={(e) => setField('airTransitTimeReq', e.target.value)} />
                  </FormField>
                  <FormField label="AWB type" htmlFor="airAwbType">
                    <Select id="airAwbType" value={form.airAwbType} onChange={(e) => setField('airAwbType', e.target.value)}>
                      <option value="master">Master</option>
                      <option value="house">House</option>
                    </Select>
                  </FormField>
                </div>
              </div>
            ) : null}

            {showSea ? (
              <div className="mb-8 border-b border-slate-200 pb-6 dark:border-slate-700">
                <p className="mb-3 text-sm font-semibold text-slate-800 dark:text-slate-100">Sea freight</p>
                <div className="grid gap-4 md:grid-cols-2">
                  <FormField label="Container type" htmlFor="seaContainerType" hint="Pick Other if the type is not listed.">
                    <Select id="seaContainerType" value={form.seaContainerType} onChange={(e) => setField('seaContainerType', e.target.value)}>
                      {seaContainerOptions.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                  <FormField
                    label="Number of containers"
                    htmlFor="seaContainerCount"
                    hint={templateUi.volumeNosAsContainerCount ? 'For sea, enter the number of containers here.' : undefined}
                  >
                    <Input
                      id="seaContainerCount"
                      type="number"
                      min="0"
                      value={form.seaContainerCount}
                      onChange={(e) => setField('seaContainerCount', e.target.value)}
                    />
                  </FormField>
                  <FormField label="Shipping line preference" htmlFor="seaShippingLinePreference">
                    <Input
                      id="seaShippingLinePreference"
                      value={form.seaShippingLinePreference}
                      onChange={(e) => setField('seaShippingLinePreference', e.target.value)}
                    />
                  </FormField>
                  <FormField label="Free days requirement" htmlFor="seaFreeDaysRequired">
                    <Input id="seaFreeDaysRequired" value={form.seaFreeDaysRequired} onChange={(e) => setField('seaFreeDaysRequired', e.target.value)} />
                  </FormField>
                  <FormField label={templateUi.cutOffEtaLabel} htmlFor="seaPortCutoffDate">
                    <Input id="seaPortCutoffDate" type="date" value={form.seaPortCutoffDate} onChange={(e) => setField('seaPortCutoffDate', e.target.value)} />
                  </FormField>
                </div>
              </div>
            ) : null}

            {showRoad ? (
              <div>
                <p className="mb-3 text-sm font-semibold text-slate-800 dark:text-slate-100">Road freight</p>
                <div className="grid gap-4 md:grid-cols-2">
                  <FormField label="Vehicle type" htmlFor="roadVehicleType">
                    <Input id="roadVehicleType" placeholder="Truck / Trailer / Reefer" value={form.roadVehicleType} onChange={(e) => setField('roadVehicleType', e.target.value)} />
                  </FormField>
                  <FormField label="Load type" htmlFor="roadLoadType">
                    <Select id="roadLoadType" value={form.roadLoadType} onChange={(e) => setField('roadLoadType', e.target.value)}>
                      <option value="full">Full</option>
                      <option value="partial">Partial</option>
                    </Select>
                  </FormField>
                  <FormField label="Route preference" htmlFor="roadRoutePreference">
                    <Input id="roadRoutePreference" value={form.roadRoutePreference} onChange={(e) => setField('roadRoutePreference', e.target.value)} />
                  </FormField>
                  <FormField label="Transit days" htmlFor="roadTransitDays">
                    <Input id="roadTransitDays" value={form.roadTransitDays} onChange={(e) => setField('roadTransitDays', e.target.value)} />
                  </FormField>
                  <div className="md:col-span-2">
                    <FormField label="Toll / permit requirements" htmlFor="roadTollPermitNotes">
                      <Textarea id="roadTollPermitNotes" rows={2} value={form.roadTollPermitNotes} onChange={(e) => setField('roadTollPermitNotes', e.target.value)} />
                    </FormField>
                  </div>
                </div>
              </div>
            ) : null}
          </Card>
        )}

        <Card tone={fdCardTone} title={`${sec.timeline}. Timeline`} accent={sectionAccent}>
          <div className="grid gap-4 md:grid-cols-2">
            {templateUi.showRequiredSchedule ? (
              <div className="md:col-span-2">
                <FormField label="Required schedule" htmlFor="requiredSchedule" hint={undefined}>
                  <Textarea id="requiredSchedule" rows={2} value={form.requiredSchedule} onChange={(e) => setField('requiredSchedule', e.target.value)} />
                </FormField>
              </div>
            ) : null}
            <FormField label="Ready date (cargo availability)" htmlFor="readyDate">
              <Input id="readyDate" type="date" value={form.readyDate} onChange={(e) => setField('readyDate', e.target.value)} />
            </FormField>
            <FormField label="Pickup date" htmlFor="pickupDate">
              <Input id="pickupDate" type="date" value={form.pickupDate} onChange={(e) => setField('pickupDate', e.target.value)} />
            </FormField>
            <FormField label="Expected delivery date" htmlFor="expectedDeliveryDate">
              <Input id="expectedDeliveryDate" type="date" value={form.expectedDeliveryDate} onChange={(e) => setField('expectedDeliveryDate', e.target.value)} />
            </FormField>
            <FormField label="Deadline / SLA" htmlFor="deadlineSla">
              <Input id="deadlineSla" type="date" value={form.deadlineSla} onChange={(e) => setField('deadlineSla', e.target.value)} />
            </FormField>
          </div>
        </Card>

        <Card tone={fdCardTone} title={`${sec.commercial}. Commercial / pricing (optional at inquiry)`} accent={sectionAccent}>
          <div className="grid gap-4 md:grid-cols-2">
            <FormField label={templateUi.targetBudgetLabel} htmlFor="targetBudget">
              <Input id="targetBudget" type="number" min="0" step="0.01" value={form.targetBudget} onChange={(e) => setField('targetBudget', e.target.value)} />
            </FormField>
            <FormField label="Currency" htmlFor="currency">
              <Input id="currency" value={form.currency} onChange={(e) => setField('currency', e.target.value)} placeholder="USD" />
            </FormField>
            <FormField label="Payment terms" htmlFor="paymentTerms">
              <Input id="paymentTerms" value={form.paymentTerms} onChange={(e) => setField('paymentTerms', e.target.value)} />
            </FormField>
            <FormField label="Prepaid / collect / credit" htmlFor="paymentCollectMode">
              <Select id="paymentCollectMode" value={form.paymentCollectMode} onChange={(e) => setField('paymentCollectMode', e.target.value)}>
                <option value="prepaid">Prepaid</option>
                <option value="collect">Collect</option>
                <option value="credit">Credit</option>
              </Select>
            </FormField>
          </div>
        </Card>

        <Card tone={fdCardTone} title={`${sec.attachments}. Attachments & documents`} subtitle="Tick the documents you expect from the customer" accent={sectionAccent}>
          <div className="flex flex-col gap-3 text-sm">
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={form.attachHasInvoice} onChange={(e) => setField('attachHasInvoice', e.target.checked)} />
              Invoice copy expected
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={form.attachHasPackingList} onChange={(e) => setField('attachHasPackingList', e.target.checked)} />
              Packing list
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={form.attachHasMsds} onChange={(e) => setField('attachHasMsds', e.target.checked)} />
              MSDS (dangerous goods)
            </label>
            <FormField label="Other documents / notes" htmlFor="attachOtherNotes">
              <Textarea id="attachOtherNotes" rows={2} value={form.attachOtherNotes} onChange={(e) => setField('attachOtherNotes', e.target.value)} />
            </FormField>
          </div>
        </Card>

        <Card tone={fdCardTone} title={`${sec.internal}. Internal notes & assignment`} accent={sectionAccent}>
          <div className="grid gap-4 md:grid-cols-2">
            {!isCreate ? (
              <FormField label="Sales person assigned" htmlFor="salesPersonAssigned">
                <Input id="salesPersonAssigned" value={form.salesPersonAssigned} onChange={(e) => setField('salesPersonAssigned', e.target.value)} />
              </FormField>
            ) : null}
            <FormField
              label="Sales owner (user)"
              htmlFor="assignedSalesUserId"
              hint="Who owns this lead. Used for sales reports."
            >
              <Select
                id="assignedSalesUserId"
                value={form.assignedSalesUserId || ''}
                onChange={(e) => setField('assignedSalesUserId', e.target.value)}
              >
                <option value="">Not set</option>
                {salesOwnerUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.email}) — {u.role}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Branch / location" htmlFor="branchLocation">
              <Input id="branchLocation" value={form.branchLocation} onChange={(e) => setField('branchLocation', e.target.value)} />
            </FormField>
            {!isCreate ? (
              <FormField label="Assigned to (legacy text)" htmlFor="assignedTo">
                <Input id="assignedTo" value={form.assignedTo} onChange={(e) => setField('assignedTo', e.target.value)} />
              </FormField>
            ) : null}
            <FormField label="Follow-up date" htmlFor="followUpDate">
              <Input id="followUpDate" type="date" value={form.followUpDate} onChange={(e) => setField('followUpDate', e.target.value)} />
            </FormField>
            {!isCreate && templateUi.showOthersWorkflow ? (
              <>
                <FormField label="Enquiry received (date & time)" htmlFor="enquiryReceivedAt">
                  <Input
                    id="enquiryReceivedAt"
                    type="datetime-local"
                    value={form.enquiryReceivedAt}
                    onChange={(e) => setField('enquiryReceivedAt', e.target.value)}
                  />
                </FormField>
                <FormField label="Quote sent (date & time)" htmlFor="quoteSentAt">
                  <Input
                    id="quoteSentAt"
                    type="datetime-local"
                    value={form.quoteSentAt}
                    onChange={(e) => setField('quoteSentAt', e.target.value)}
                  />
                </FormField>
              </>
            ) : null}
            <div className="md:col-span-2">
              <FormField label="Internal notes" htmlFor="internalNotes">
                <Textarea id="internalNotes" rows={3} value={form.internalNotes} onChange={(e) => setField('internalNotes', e.target.value)} />
              </FormField>
            </div>
          </div>
        </Card>

        {!isCreate ? (
        <Card tone={fdCardTone} title={`${sec.linkages}. Related records`} subtitle="Reference numbers of the quote, booking, shipment and invoice for this enquiry" accent={sectionAccent}>
          <div className="grid gap-4 md:grid-cols-2">
            <FormField label="Linked quotation id" htmlFor="linkedQuotationId">
              <Input id="linkedQuotationId" value={form.linkedQuotationId} onChange={(e) => setField('linkedQuotationId', e.target.value)} />
            </FormField>
            <FormField label="Linked booking id" htmlFor="linkedBookingId">
              <Input id="linkedBookingId" value={form.linkedBookingId} onChange={(e) => setField('linkedBookingId', e.target.value)} />
            </FormField>
            <FormField label="Linked shipment / tracking id" htmlFor="linkedShipmentId">
              <Input id="linkedShipmentId" value={form.linkedShipmentId} onChange={(e) => setField('linkedShipmentId', e.target.value)} />
            </FormField>
            <FormField label="Linked invoice id" htmlFor="linkedInvoiceId">
              <Input id="linkedInvoiceId" value={form.linkedInvoiceId} onChange={(e) => setField('linkedInvoiceId', e.target.value)} />
            </FormField>
          </div>
        </Card>
        ) : null}

        <FreightPricingLineItemsSection
          form={form}
          setForm={setForm}
          pricingUsers={pricingUsers}
          errors={errors}
          sectionAccent={sectionAccent}
          fdCardTone={fdCardTone}
        />

        <FreightPricingTeamSection
          form={form}
          setForm={setForm}
          pricingUsers={pricingUsers}
          sectionAccent={sectionAccent}
          fdCardTone={fdCardTone}
        />

        <FormActions onReset={reset} onCancel={() => navigate(listPath)} sticky status={draftStatus}>
          <Button type="submit" variant="primary" data-testid={submitTestId}>
            {submitLabel}
          </Button>
        </FormActions>
      </form>
    </div>
    </FieldConfidenceContext.Provider>
  )
}
