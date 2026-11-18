import { useMemo, useState, useCallback } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useAppStore } from '../../store/useAppStore'
import { EnquiryForm } from './EnquiryForm'
import { QuickEnquiryForm } from './QuickEnquiryForm'
import { cloneForm, emptyEnquiry } from './enquiryShared'
import { useFormDraft } from '../../hooks/useFormDraft'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { toast } from 'sonner'
import './freightDeskEnquiry.css'

/** A draft is only worth keeping once something meaningful has been typed. */
function isBlankEnquiry(f) {
  const cargo = (f.cargoLines || []).some((c) => String(c?.description || '').trim())
  return !f.clientId && !cargo && !String(f.commodityDescription || '').trim() && !String(f.originCity || '').trim()
}

function FullEnquiryCreate() {
  const navigate = useNavigate()
  const addEnquiry = useAppStore((s) => s.addEnquiry)
  const blank = useMemo(() => emptyEnquiry(), [])
  const [form, setForm] = useState(() => cloneForm(blank))
  const [formKey, setFormKey] = useState(0)
  const draft = useFormDraft('enquiry-new', form, {
    isEmpty: isBlankEnquiry,
    onRestore: (data) => {
      setForm(cloneForm({ ...emptyEnquiry(), ...data }))
      setFormKey((k) => k + 1)
    },
  })

  const onControlledReset = useCallback(() => {
    setForm(cloneForm(emptyEnquiry()))
  }, [])

  function handleSubmit(payload) {
    void (async () => {
      try {
        await addEnquiry({ ...payload, pricingByUser: {} })
        draft.clear()
        toast.success('Enquiry created')
        navigate('/enquiries', { replace: true })
      } catch (e) {
        const d = e?.response?.data?.detail
        toast.error(typeof d === 'string' ? d : e?.message || 'Could not create enquiry')
      }
    })()
  }

  return (
    <>
      {draft.pendingDraft ? (
        <Alert variant="info" title="You have an unsaved enquiry">
          <p className="text-sm">
            We kept what you typed on this device at {draft.pendingDraft.savedAtLabel}. Continue where you left off?
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" variant="primary" onClick={draft.restore}>
              Continue draft
            </Button>
            <Button type="button" variant="ghost" onClick={draft.discard}>
              Start fresh
            </Button>
          </div>
        </Alert>
      ) : null}
      <EnquiryForm
        key={`create-freight-${formKey}`}
        defaultValues={blank}
        form={form}
        setForm={setForm}
        onControlledReset={onControlledReset}
        showPageHeader={false}
        isCreate
        onSubmitRecord={handleSubmit}
        submitLabel="Create enquiry"
        title="Enquiry details"
        subtitle="Every detail of the enquiry in one place."
        accent="from-[var(--color-va-blue)] to-slate-700"
        draftStatus={draft.statusText}
      />
    </>
  )
}

export function EnquiriesCreate() {
  const [params, setParams] = useSearchParams()
  const full = params.get('form') === 'full'

  return (
    <div className="app-page fd-skin-portal pb-8">
      <div className="fd-shell space-y-6">
        <div className="fd-topbar">
          <h1>New enquiry</h1>
          {full ? (
            <p>
              The full form has nine sections. Only the client and a cargo description are required.{' '}
              <Link to="/enquiries/new" className="font-semibold underline">
                Switch to the quick form
              </Link>
            </p>
          ) : (
            <p>
              Log the essentials now and add the rest later.{' '}
              <button
                type="button"
                className="font-semibold underline"
                data-testid="open-full-enquiry-form"
                onClick={() => setParams({ form: 'full' })}
              >
                Open the full form instead
              </button>
            </p>
          )}
        </div>
        {full ? <FullEnquiryCreate /> : <QuickEnquiryForm />}
      </div>
    </div>
  )
}
