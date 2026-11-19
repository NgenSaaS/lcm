import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { useSettingsSection } from '../../components/settings/SettingsChanges'
import { useAppStore } from '../../store/useAppStore'
import { apiGetDocumentNumbering, apiSaveDocumentNumbering } from '../../services/crmApi'
import { CODE_MODULE_KEYS, DATE_PATTERN_OPTIONS } from '../../services/businessCodeGenerator'
import {
  changedModules,
  formErrors,
  formFromServer,
  previewFor,
  timeZoneOptions,
  withBrowserFormats,
} from './documentNumberingShared'

const MODULE_LABELS = { enquiry: 'Enquiries', quotation: 'Quotations', invoice: 'Invoices' }
const ONE = { enquiry: 'enquiry', quotation: 'quotation', invoice: 'invoice' }
const labelCls = 'mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400'
const selectCls =
  'w-full rounded-none border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100'

/**
 * Document numbering kept on the server: one format and one running number per workspace, used
 * for every enquiry, quotation and invoice saved without a number — whoever saves it, and also for
 * enquiries created from approved drafts and documents.
 */
export function SettingsDocumentNumberingServer({ readOnly = false }) {
  const browserConventions = useAppStore((s) => s.codeConventions)
  const [server, setServer] = useState(null)
  const [canEdit, setCanEdit] = useState(false)
  const [form, setForm] = useState(null)
  const [fromBrowser, setFromBrowser] = useState([])
  const [loadError, setLoadError] = useState('')

  const apply = useCallback(
    (data, { offerBrowser = false } = {}) => {
      setServer(data.modules)
      setCanEdit(Boolean(data.canEdit))
      const base = formFromServer(data.modules)
      if (offerBrowser && data.canEdit) {
        const r = withBrowserFormats(base, data.modules, browserConventions)
        setForm(r.form)
        setFromBrowser(r.fromBrowser)
      } else {
        setForm(base)
        setFromBrowser([])
      }
    },
    [browserConventions],
  )

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const data = await apiGetDocumentNumbering()
        if (!cancelled) apply(data, { offerBrowser: true })
      } catch (e) {
        if (!cancelled) setLoadError(e?.response?.data?.detail || 'Could not load document numbering.')
      }
    })()
    return () => {
      cancelled = true
    }
    // Load once; browser formats are only offered on first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const editable = canEdit && !readOnly
  const errors = useMemo(() => (form ? formErrors(form) : {}), [form])
  const body = useMemo(() => (form && server ? changedModules(form, server) : null), [form, server])
  const dirty = editable && Boolean(body)

  const save = useCallback(async () => {
    if (!body) return true
    if (Object.keys(errors).length) {
      toast.error('Fix the highlighted numbering fields first')
      return false
    }
    try {
      const data = await apiSaveDocumentNumbering(body)
      apply(data)
      toast.success('Document numbering saved for everyone')
      return true
    } catch (e) {
      const d = e?.response?.data?.detail
      toast.error(typeof d === 'string' ? d : 'Could not save document numbering')
      return false
    }
  }, [apply, body, errors])

  useSettingsSection('document-numbering', {
    title: 'Document numbering',
    order: 5,
    dirty,
    save,
    discard: () => {
      if (server) setForm(formFromServer(server))
      setFromBrowser([])
    },
  })

  const set = (key, patch) => setForm((f) => ({ ...f, [key]: { ...f[key], ...patch } }))

  return (
    <Card
      title="Document numbering"
      subtitle="How new enquiries, quotations and invoices are numbered when no number is typed in. One running number per workspace, assigned by the server when the record is saved — so two people can never get the same number."
      accent="from-indigo-500 to-slate-900"
    >
      {loadError ? (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {loadError}
        </p>
      ) : !form ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <div className="space-y-10" data-testid="document-numbering">
          {fromBrowser.length > 0 ? (
            <p role="status" className="border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
              Filled in from the format saved in this browser for{' '}
              {fromBrowser.map((k) => MODULE_LABELS[k].toLowerCase()).join(', ')}. Save to use it for
              everyone in the workspace.
            </p>
          ) : null}
          {!editable ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">Only admins and managers can change numbering.</p>
          ) : null}
          {CODE_MODULE_KEYS.map((key) => {
            const m = form[key]
            const id = (f) => `dn-${key}-${f}`
            const err = (f) => errors[`${key}.${f}`]
            const field = (f, label, input) => (
              <div>
                <label className={labelCls} htmlFor={id(f)}>
                  {label}
                </label>
                {input}
                {err(f) ? (
                  <p id={`${id(f)}-err`} className="mt-1 text-xs text-red-700 dark:text-red-300">
                    {err(f)}
                  </p>
                ) : null}
              </div>
            )
            const inputProps = (f) => ({
              id: id(f),
              disabled: !editable,
              'aria-invalid': err(f) ? true : undefined,
              'aria-describedby': err(f) ? `${id(f)}-err` : undefined,
            })
            return (
              <section key={key} className="border-t border-slate-100 pt-8 first:border-t-0 first:pt-0 dark:border-slate-800">
                <h3 className="mb-4 text-sm font-bold text-slate-900 dark:text-white">{MODULE_LABELS[key]}</h3>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {field('prefix', 'Prefix', <Input {...inputProps('prefix')} value={m.prefix} maxLength={24} onChange={(e) => set(key, { prefix: e.target.value })} />)}
                  {field('suffix', 'Suffix', <Input {...inputProps('suffix')} value={m.suffix} maxLength={24} placeholder="Optional" onChange={(e) => set(key, { suffix: e.target.value })} />)}
                  {field('digits', 'Number digits', <Input {...inputProps('digits')} type="number" min={1} max={12} value={m.digits} onChange={(e) => set(key, { digits: e.target.value })} />)}
                  {field('separator', 'Separator', <Input {...inputProps('separator')} value={m.separator} maxLength={3} placeholder="-" onChange={(e) => set(key, { separator: e.target.value })} />)}
                  {field(
                    'datePattern',
                    'Date in the number',
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        aria-label={`Add the date to ${ONE[key]} numbers`}
                        className="h-4 w-4 rounded border-slate-300"
                        checked={m.appendDate}
                        disabled={!editable}
                        onChange={(e) => set(key, { appendDate: e.target.checked })}
                      />
                      <select
                        {...inputProps('datePattern')}
                        disabled={!editable || !m.appendDate}
                        className={selectCls}
                        value={m.datePattern}
                        onChange={(e) => set(key, { datePattern: e.target.value })}
                      >
                        {DATE_PATTERN_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>,
                  )}
                  {field(
                    'timeZone',
                    'Time zone for the date',
                    <select {...inputProps('timeZone')} className={selectCls} value={m.timeZone} onChange={(e) => set(key, { timeZone: e.target.value })}>
                      {timeZoneOptions(m.timeZone).map((z) => (
                        <option key={z} value={z}>
                          {z}
                        </option>
                      ))}
                    </select>,
                  )}
                  {field('nextNumber', 'Next number', <Input {...inputProps('nextNumber')} type="number" min={1} value={m.nextNumber} onChange={(e) => set(key, { nextNumber: e.target.value })} />)}
                </div>
                <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                  Next {ONE[key]} will be{' '}
                  <code className="bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-800 dark:bg-slate-800 dark:text-slate-200" data-testid={`numbering-preview-${key}`}>
                    {previewFor(key, m)}
                  </code>
                  {server?.[key]?.lastNumber ? ` · last issued: ${server[key].lastNumber}` : ''}. A number that already exists is skipped.
                </p>
              </section>
            )
          })}
        </div>
      )}
    </Card>
  )
}
