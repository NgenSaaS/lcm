import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { Textarea } from '../ui/Textarea'
import { useAppStore } from '../../store/useAppStore'
import { useFormClients } from '../../hooks/useFormClients'
import { getMergedCountries } from '../../services/locationRegistry'
import { SEA_CONTAINER_TYPES } from '../../pages/enquiries/enquiryShared'
import { toast } from 'sonner'
import { QuickEnquiryIcon } from './QuickEnquiryIcon'
import {
  QUICK_STEP_IDS,
  QUICK_PACKAGING,
  QUICK_COMMODITY_CHIPS,
  emptyQuickEnquiryState,
  validateQuickStep,
  buildQuickEnquiryPayload,
  summarizeQuickEnquiry,
  getRecentClients,
  getLastEnquiryForClient,
  applyLastEnquiryHints,
} from './quickEnquiryShared'
import './quickEnquiryBot.css'

const STEP_TITLES = {
  client: 'Which client?',
  direction: 'Import or export?',
  mode: 'How will it move?',
  route: 'From → To',
  commodity: 'What are you shipping?',
  packaging: 'Packaging & quantity',
  cargoSize: 'Weight & size',
  when: 'When is cargo ready?',
  extras: 'Anything else?',
  review: 'Review & create',
}

const STEP_HINTS = {
  client: 'Pick an existing client — recent ones appear below.',
  direction: 'Is cargo coming in or going out?',
  mode: 'Choose the main transport mode.',
  route: 'Origin and destination cities.',
  commodity: 'Short description of the goods.',
  packaging: 'How the cargo is packed.',
  cargoSize: 'Weight, volume, or container count.',
  when: 'When can we pick up or load?',
  extras: 'Optional flags for pricing.',
  review: 'Confirm before creating the enquiry.',
}

function QebChip({ active, children, onClick }) {
  return (
    <button type="button" onClick={onClick} className={`qeb-chip ${active ? 'qeb-chip--active' : ''}`}>
      {children}
    </button>
  )
}

function QebTile({ active, icon, label, sub, onClick }) {
  return (
    <button type="button" onClick={onClick} className={`qeb-tile ${active ? 'qeb-tile--active' : ''}`}>
      <span className="qeb-tile-icon" aria-hidden>
        {icon}
      </span>
      <span className="text-sm">{label}</span>
      {sub ? <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">{sub}</span> : null}
    </button>
  )
}

function QebProgress({ stepIndex, total }) {
  const pct = Math.round(((stepIndex + 1) / total) * 100)
  return (
    <div className="qeb-progress-track" aria-hidden>
      {Array.from({ length: total }, (_, i) => (
        <div key={i} className="qeb-progress-seg">
          <div className="qeb-progress-fill" style={{ width: i <= stepIndex ? '100%' : '0%' }} />
        </div>
      ))}
      <span className="sr-only">{pct}% complete</span>
    </div>
  )
}

export function QuickEnquiryWizard({ open, onClose }) {
  const navigate = useNavigate()
  const addEnquiry = useAppStore((s) => s.addEnquiry)
  const enquiries = useAppStore((s) => s.enquiries)
  const { clients, loading: clientsLoading } = useFormClients()
  const countries = useMemo(() => getMergedCountries(), [])

  const [stepIndex, setStepIndex] = useState(0)
  const [state, setState] = useState(() => emptyQuickEnquiryState())
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const stepId = QUICK_STEP_IDS[stepIndex]
  const recentClients = useMemo(() => getRecentClients(enquiries, clients, 5), [enquiries, clients])

  function patch(partial) {
    setState((s) => ({ ...s, ...partial }))
    setError('')
  }

  function resetWizard() {
    setStepIndex(0)
    setState(emptyQuickEnquiryState())
    setError('')
    setSubmitting(false)
  }

  function handleClose() {
    resetWizard()
    onClose?.()
  }

  useEffect(() => {
    if (!open) return
    const onKey = (e) => {
      if (e.key === 'Escape') handleClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  function goNext() {
    const err = validateQuickStep(stepId, state)
    if (err) {
      setError(err)
      return
    }
    if (stepIndex < QUICK_STEP_IDS.length - 1) {
      setStepIndex((i) => i + 1)
      setError('')
    }
  }

  function goBack() {
    if (stepIndex > 0) {
      setStepIndex((i) => i - 1)
      setError('')
    }
  }

  function applyClientHints(clientId) {
    const last = getLastEnquiryForClient(enquiries, clientId)
    if (last) {
      setState((s) => applyLastEnquiryHints({ ...s, clientId }, last))
    } else {
      patch({ clientId })
    }
  }

  async function handleCreate() {
    const err = validateQuickStep('when', state)
    if (err) {
      setError(err)
      return
    }
    setSubmitting(true)
    try {
      const payload = buildQuickEnquiryPayload(state, clients)
      const row = await addEnquiry({ ...payload, pricingByUser: {} })
      toast.success('Quick enquiry created')
      handleClose()
      if (row?.id) navigate(`/enquiries/${row.id}/edit`)
      else navigate('/enquiries')
    } catch (e) {
      const d = e?.response?.data?.detail
      toast.error(typeof d === 'string' ? d : e?.message || 'Could not create enquiry')
    } finally {
      setSubmitting(false)
    }
  }

  const summary = summarizeQuickEnquiry(state, clients)

  const stepContent = (
    <AnimatePresence mode="wait">
      <motion.div
        key={stepId}
        initial={{ opacity: 0, x: 16 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: -12 }}
        transition={{ duration: 0.22, ease: 'easeOut' }}
        className="min-h-[11rem]"
      >
        {stepId === 'client' ? (
          <div className="space-y-4">
            <Select
              value={state.clientId}
              disabled={clientsLoading}
              onChange={(e) => applyClientHints(e.target.value)}
              className="w-full"
            >
              <option value="">{clientsLoading ? 'Loading clients…' : 'Select client…'}</option>
              {[...clients]
                .sort((a, b) => String(a.companyName || a.name).localeCompare(String(b.companyName || b.name)))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.companyName || c.name}
                  </option>
                ))}
            </Select>
            {recentClients.length ? (
              <div>
                <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Recent</p>
                <div className="flex flex-wrap gap-2">
                  {recentClients.map((c) => (
                    <QebChip key={c.id} active={state.clientId === c.id} onClick={() => applyClientHints(c.id)}>
                      {c.companyName || c.name}
                    </QebChip>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {stepId === 'direction' ? (
          <div className="grid grid-cols-2 gap-3">
            <QebTile
              active={state.shipmentType === 'import'}
              icon="📥"
              label="Import"
              sub="Cargo coming in"
              onClick={() => patch({ shipmentType: 'import' })}
            />
            <QebTile
              active={state.shipmentType === 'export'}
              icon="📤"
              label="Export"
              sub="Cargo going out"
              onClick={() => patch({ shipmentType: 'export' })}
            />
          </div>
        ) : null}

        {stepId === 'mode' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <QebTile active={state.serviceType === 'air'} icon="✈️" label="Air" onClick={() => patch({ serviceType: 'air' })} />
              <QebTile active={state.serviceType === 'sea'} icon="🚢" label="Sea" onClick={() => patch({ serviceType: 'sea' })} />
              <QebTile active={state.serviceType === 'road'} icon="🚛" label="Road" onClick={() => patch({ serviceType: 'road' })} />
              <QebTile
                active={state.serviceType === 'multimodal'}
                icon="🔀"
                label="Multimodal"
                onClick={() => patch({ serviceType: 'multimodal' })}
              />
            </div>
            {state.serviceType === 'sea' || state.serviceType === 'multimodal' ? (
              <div className="flex flex-wrap gap-2">
                {['FCL', 'LCL', 'Break-bulk'].map((v) => (
                  <QebChip key={v} active={state.seaMode === v} onClick={() => patch({ seaMode: v })}>
                    {v}
                  </QebChip>
                ))}
              </div>
            ) : null}
            {state.serviceType === 'air' ? (
              <div className="flex flex-wrap gap-2">
                {['Standard', 'Express', 'Charter'].map((v) => (
                  <QebChip key={v} active={(state.airMode || 'Standard') === v} onClick={() => patch({ airMode: v })}>
                    {v}
                  </QebChip>
                ))}
              </div>
            ) : null}
            {state.serviceType === 'road' || state.serviceType === 'multimodal' ? (
              <div className="flex flex-wrap gap-2">
                <QebChip active={state.roadMode === 'FTL'} onClick={() => patch({ roadMode: 'FTL' })}>
                  Full truck
                </QebChip>
                <QebChip active={state.roadMode === 'LTL'} onClick={() => patch({ roadMode: 'LTL' })}>
                  Part load
                </QebChip>
              </div>
            ) : null}
          </div>
        ) : null}

        {stepId === 'route' ? (
          <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
            <div className="space-y-2 qeb-route-card">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-va-blue)]">From</p>
              <Input placeholder="City" value={state.originCity} onChange={(e) => patch({ originCity: e.target.value })} />
              <Select value={state.originCountry} onChange={(e) => patch({ originCountry: e.target.value })}>
                <option value="">Country (optional)</option>
                {countries.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="qeb-route-arrow hidden sm:flex" aria-hidden>
              →
            </div>
            <div className="space-y-2 qeb-route-card">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-va-brand-word-2)]">To</p>
              <Input placeholder="City" value={state.destCity} onChange={(e) => patch({ destCity: e.target.value })} />
              <Select value={state.destCountry} onChange={(e) => patch({ destCountry: e.target.value })}>
                <option value="">Country (optional)</option>
                {countries.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        ) : null}

        {stepId === 'commodity' ? (
          <div className="space-y-3">
            <Input
              placeholder="e.g. Industrial pumps, cotton yarn"
              value={state.commodityDescription}
              onChange={(e) => patch({ commodityDescription: e.target.value })}
            />
            <div className="flex flex-wrap gap-2">
              {QUICK_COMMODITY_CHIPS.map((label) => (
                <QebChip
                  key={label}
                  active={state.commodityDescription === label}
                  onClick={() => patch({ commodityDescription: label })}
                >
                  {label}
                </QebChip>
              ))}
            </div>
          </div>
        ) : null}

        {stepId === 'packaging' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {QUICK_PACKAGING.map(({ value, label }) => (
                <QebChip
                  key={value}
                  active={state.packagingType === value}
                  onClick={() => patch({ packagingType: value })}
                >
                  {label}
                </QebChip>
              ))}
            </div>
            <Input
              type="number"
              min={1}
              placeholder="Quantity (e.g. 12 pallets)"
              value={state.numPackages}
              onChange={(e) => patch({ numPackages: e.target.value })}
            />
          </div>
        ) : null}

        {stepId === 'cargoSize' ? (
          <div className="space-y-4">
            {(state.serviceType === 'sea' || state.serviceType === 'multimodal') && state.seaMode === 'FCL' ? (
              <>
                <Input
                  type="number"
                  min={1}
                  placeholder="Number of containers"
                  value={state.seaContainerCount}
                  onChange={(e) => patch({ seaContainerCount: e.target.value, skipCargoSize: false })}
                />
                <Select value={state.seaContainerType} onChange={(e) => patch({ seaContainerType: e.target.value })}>
                  {SEA_CONTAINER_TYPES.filter((t) =>
                    ['20GP', '40GP', '40HC', '45HC', '20RF', '40RF'].includes(t.value),
                  ).map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </Select>
              </>
            ) : (
              <div className="grid gap-3 grid-cols-2">
                <Input
                  type="number"
                  min={0}
                  placeholder="Weight (kg)"
                  value={state.grossWeightKg}
                  onChange={(e) => patch({ grossWeightKg: e.target.value, skipCargoSize: false })}
                />
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="Volume (CBM)"
                  value={state.volumeCbm}
                  onChange={(e) => patch({ volumeCbm: e.target.value, skipCargoSize: false })}
                />
              </div>
            )}
            <button
              type="button"
              className="qeb-skip-tbd"
              onClick={() => patch({ skipCargoSize: true, grossWeightKg: '', volumeCbm: '', seaContainerCount: '' })}
            >
              Don&apos;t know yet — mark as TBD
            </button>
          </div>
        ) : null}

        {stepId === 'when' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {[
                { v: 'today', label: 'Today', icon: '⚡' },
                { v: 'week', label: 'This week', icon: '📅' },
                { v: 'date', label: 'Pick date', icon: '🗓️' },
                { v: 'unknown', label: 'Not sure', icon: '❓' },
              ].map(({ v, label, icon }) => (
                <QebTile
                  key={v}
                  active={state.readyPreset === v}
                  icon={icon}
                  label={label}
                  onClick={() => patch({ readyPreset: v })}
                />
              ))}
            </div>
            {state.readyPreset === 'date' ? (
              <Input type="date" value={state.readyDate} onChange={(e) => patch({ readyDate: e.target.value })} />
            ) : null}
            <div>
              <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Delivery by (optional)</p>
              <Input type="date" value={state.expectedDeliveryDate} onChange={(e) => patch({ expectedDeliveryDate: e.target.value })} />
            </div>
          </div>
        ) : null}

        {stepId === 'extras' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {[
                { key: 'customsClearanceDestination', label: '🛃 Customs' },
                { key: 'dangerousGoods', label: '⚠️ DG' },
                { key: 'tempControlRequired', label: '❄️ Reefer' },
                { key: 'insuranceRequired', label: '🛡️ Insurance' },
              ].map(({ key, label }) => (
                <QebChip key={key} active={Boolean(state[key])} onClick={() => patch({ [key]: !state[key] })}>
                  {label}
                </QebChip>
              ))}
            </div>
            <Textarea
              rows={3}
              placeholder="Notes for pricing (optional)"
              value={state.enquiryRemarks}
              onChange={(e) => patch({ enquiryRemarks: e.target.value })}
            />
          </div>
        ) : null}

        {stepId === 'review' ? (
          <div className="qeb-review">
            <div className="qeb-review-inner space-y-0">
              {[
                ['Client', summary.clientName],
                ['Move', `${summary.direction} · ${summary.modeLabel}`],
                ['Route', summary.route || '—'],
                ['Cargo', summary.commodity],
                ['Packaging', summary.packaging],
                ['Size', summary.cargoSize],
                ['Ready', summary.when],
              ].map(([label, value]) => (
                <div key={label} className="qeb-review-row">
                  <span className="qeb-review-label">{label}</span>
                  <span className="qeb-review-value">{value}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {error ? (
          <p className="mt-3 border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </p>
        ) : null}
      </motion.div>
    </AnimatePresence>
  )

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          className="qeb-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <button
            type="button"
            className="no-print absolute inset-0 bg-slate-900/65 backdrop-blur-[3px]"
            aria-label="Close quick enquiry"
            onClick={handleClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="qeb-title"
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="qeb-panel relative z-10"
          >
            <header className="qeb-header">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="qeb-header-icon">
                    <QuickEnquiryIcon className="h-7 w-7" variant="on-gradient" />
                  </div>
                  <div>
                    <p id="qeb-title" className="text-base font-black tracking-tight">
                      Quick enquiry
                    </p>
                    <p className="text-xs font-medium text-white/85">~60 seconds · sales assistant</p>
                  </div>
                </div>
                <button type="button" onClick={handleClose} className="qeb-header-close" aria-label="Close">
                  ✕
                </button>
              </div>
              <div className="mt-3 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-white/90">
                <span>
                  Step {stepIndex + 1} / {QUICK_STEP_IDS.length}
                </span>
                <span className="truncate pl-2">{STEP_TITLES[stepId]}</span>
              </div>
              <QebProgress stepIndex={stepIndex} total={QUICK_STEP_IDS.length} />
            </header>

            <div className="qeb-body">
              <h3 className="mb-1 text-lg font-black text-slate-900 dark:text-white">{STEP_TITLES[stepId]}</h3>
              <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">{STEP_HINTS[stepId]}</p>
              {stepContent}
            </div>

            <footer className="qeb-footer flex flex-wrap items-center justify-between gap-2">
              <div>
                {stepIndex > 0 && stepId !== 'review' ? (
                  <Button type="button" variant="ghost" onClick={goBack}>
                    ← Back
                  </Button>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {stepId === 'extras' ? (
                  <Button type="button" variant="secondary" onClick={() => setStepIndex(QUICK_STEP_IDS.indexOf('review'))}>
                    Skip to review
                  </Button>
                ) : null}
                {stepId === 'review' ? (
                  <Button
                    type="button"
                    variant="primary"
                    disabled={submitting}
                    className="!bg-gradient-to-r !from-[var(--color-va-blue)] !to-[var(--color-va-brand-word-2)] !border-0 shadow-md"
                    onClick={() => void handleCreate()}
                  >
                    {submitting ? 'Creating…' : 'Create enquiry ✓'}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="primary"
                    className="!bg-gradient-to-r !from-[var(--color-va-blue)] !to-[var(--color-va-brand-word-2)] !border-0 shadow-md"
                    onClick={goNext}
                  >
                    Next →
                  </Button>
                )}
              </div>
            </footer>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}
