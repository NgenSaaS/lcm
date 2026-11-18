import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { apiGetTargets, apiSaveTargets } from '../../services/crmApi'
import { isApiMode } from '../../services/apiMode'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { FormActions } from '../../components/forms/FormActions'
import { formatMoney } from '../../utils/dashboardInsights'
import { progressPct, targetsChanged, targetsSaveBody, toInputValue } from './targetsShared'

const METRICS = [
  { key: 'enquiries', label: 'Enquiries', money: false },
  { key: 'quotations', label: 'Quotations', money: false },
  { key: 'revenuePaid', label: 'Paid revenue', money: true },
]

function monthKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function shiftMonth(key, delta) {
  const [y, m] = key.split('-').map(Number)
  return monthKey(new Date(y, m - 1 + delta, 1))
}

/** Actual vs target, as words and a bar. */
function Progress({ actual, target, money, label }) {
  const fmt = (n) => (money ? formatMoney(n) : String(Math.round(Number(n) || 0)))
  if (target == null) return <p className="text-xs text-[var(--lcm-text-muted)]">{fmt(actual)} so far · no target</p>
  const pct = progressPct(actual, target)
  return (
    <div className="min-w-[8rem]">
      <div className="flex justify-between gap-2 text-xs">
        <span>
          {fmt(actual)} of {fmt(target)}
        </span>
        <span className="font-semibold tabular-nums">{pct}%</span>
      </div>
      <div
        className="mt-1 h-2 bg-[var(--lcm-border)]"
        role="progressbar"
        aria-label={`${label}: ${pct}% of target`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(pct, 100)}
      >
        <div
          className={pct >= 100 ? 'h-2 bg-[var(--lcm-success,#059669)]' : 'h-2 bg-[var(--lcm-primary)]'}
          style={{ width: `${Math.min(pct, 100)}%` }}
        />
      </div>
    </div>
  )
}

/**
 * UX-14 — managers set monthly targets for the team and each salesperson, and see progress.
 */
export function TargetsPage() {
  const [month, setMonth] = useState(() => monthKey(new Date()))
  const [data, setData] = useState(null)
  const [draft, setDraft] = useState({})
  const [loading, setLoading] = useState(isApiMode())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const fromData = useCallback((d) => {
    const next = { team: {} }
    METRICS.forEach((m) => {
      next.team[m.key] = toInputValue(d?.team?.targets?.[m.key])
    })
    ;(d?.people || []).forEach((p) => {
      next[p.userId] = {}
      METRICS.forEach((m) => {
        next[p.userId][m.key] = toInputValue(p.targets?.[m.key])
      })
    })
    return next
  }, [])

  const load = useCallback(
    async (key) => {
      if (!isApiMode()) return
      setLoading(true)
      setError(null)
      try {
        const d = await apiGetTargets(key)
        setData(d)
        setDraft(fromData(d))
      } catch (e) {
        setError(e?.response?.data?.detail || e?.message || 'Could not load targets')
      } finally {
        setLoading(false)
      }
    },
    [fromData],
  )

  useEffect(() => {
    void load(month)
  }, [load, month])

  const saved = useMemo(() => (data ? fromData(data) : {}), [data, fromData])
  const dirty = data ? targetsChanged(saved, draft) : false
  const canEdit = Boolean(data?.canEdit)

  function setValue(rowKey, metric, value) {
    setDraft((d) => ({ ...d, [rowKey]: { ...(d[rowKey] || {}), [metric]: value } }))
  }

  async function save(e) {
    e?.preventDefault()
    if (!dirty || saving) return
    setSaving(true)
    try {
      // Send only the boxes that changed, so other entries keep who last set them.
      const d = await apiSaveTargets(targetsSaveBody(month, saved, draft))
      setData(d)
      setDraft(fromData(d))
      toast.success(`Targets for ${d.label} saved`)
    } catch (err) {
      const msg = err?.response?.data?.detail
      toast.error(typeof msg === 'string' ? msg : err?.message || 'Could not save targets')
    } finally {
      setSaving(false)
    }
  }

  function changeMonth(delta) {
    if (dirty && !window.confirm('You have unsaved targets. Leave this month without saving?')) return
    setMonth((m) => shiftMonth(m, delta))
  }

  const rows = data
    ? [
        { key: 'team', name: 'Whole team', targets: data.team?.targets, actual: data.team?.actual, strong: true },
        ...(data.people || []).map((p) => ({ key: p.userId, name: p.name, targets: p.targets, actual: p.actual })),
      ]
    : []

  return (
    <div className="app-page space-y-6 pb-8">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--lcm-text)]">Targets</h1>
          <p className="mt-1 text-sm text-[var(--lcm-text-muted)]">
            Set monthly goals for the team and each salesperson. Progress counts enquiries and quotations created in the
            month, and invoices marked paid.
          </p>
        </div>
        <div className="flex items-center gap-2" role="group" aria-label="Choose month">
          <Button type="button" variant="ghost" onClick={() => changeMonth(-1)} aria-label="Previous month">
            ‹
          </Button>
          <span className="min-w-[7rem] text-center font-semibold" aria-live="polite">
            {data?.label || month}
          </span>
          <Button type="button" variant="ghost" onClick={() => changeMonth(1)} aria-label="Next month">
            ›
          </Button>
        </div>
      </div>

      {!isApiMode() ? (
        <Card>
          <p className="text-sm text-[var(--lcm-text-muted)]">Not available in the offline demo.</p>
        </Card>
      ) : loading && !data ? (
        <Card>
          <p className="text-sm text-[var(--lcm-text-muted)]">Loading…</p>
        </Card>
      ) : error ? (
        <Card>
          <p className="text-sm text-[var(--lcm-danger)]">{String(error)}</p>
          <Button type="button" variant="secondary" className="mt-2" onClick={() => void load(month)}>
            Try again
          </Button>
        </Card>
      ) : (
        <form onSubmit={save} noValidate>
          <Card title={`Targets for ${data?.label || month}`} subtitle="Leave a box empty for no target.">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="border-b border-[var(--lcm-border)] text-left text-xs text-[var(--lcm-text-muted)]">
                    <th scope="col" className="py-2 pr-4 font-semibold">
                      Who
                    </th>
                    {METRICS.map((m) => (
                      <th key={m.key} scope="col" className="py-2 pr-4 font-semibold">
                        {m.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.key} className="border-b border-[var(--lcm-border)] align-top">
                      <th scope="row" className={`py-3 pr-4 text-left ${r.strong ? 'font-bold' : 'font-medium'}`}>
                        {r.name}
                      </th>
                      {METRICS.map((m) => {
                        const id = `tgt-${r.key}-${m.key}`
                        return (
                          <td key={m.key} className="py-3 pr-4">
                            {canEdit ? (
                              <>
                                <label htmlFor={id} className="sr-only">
                                  {`${m.label} target for ${r.name}`}
                                </label>
                                <Input
                                  id={id}
                                  type="number"
                                  inputMode="decimal"
                                  min="0"
                                  step={m.money ? '100' : '1'}
                                  placeholder="No target"
                                  className="mb-2 max-w-[9rem]"
                                  value={draft[r.key]?.[m.key] ?? ''}
                                  onChange={(e) => setValue(r.key, m.key, e.target.value)}
                                />
                              </>
                            ) : null}
                            <Progress
                              actual={r.actual?.[m.key]}
                              target={r.targets?.[m.key]}
                              money={m.money}
                              label={`${r.name} ${m.label}`}
                            />
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length <= 1 ? (
              <p className="mt-3 text-sm text-[var(--lcm-text-muted)]">
                No salespeople yet. Add people with the Sales role under Users to set personal targets.
              </p>
            ) : null}
          </Card>
          {canEdit ? (
            <FormActions
              sticky
              onReset={dirty ? () => setDraft(saved) : undefined}
              resetLabel="Discard changes"
              status={dirty ? 'You have unsaved targets.' : 'All targets saved.'}
            >
              <Button type="submit" variant="primary" disabled={!dirty || saving}>
                {saving ? 'Saving…' : 'Save targets'}
              </Button>
            </FormActions>
          ) : null}
        </form>
      )}
    </div>
  )
}
