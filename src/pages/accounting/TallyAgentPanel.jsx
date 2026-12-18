import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import {
  apiCreateTallyPairingCode,
  apiDeleteTallyCompany,
  apiDownloadTallyAgentInstaller,
  apiGetTallyAgent,
  apiPauseTallyAgent,
  apiRetryAccountingOutbox,
  apiRevokeTallyAgent,
  apiSaveTallyCompanies,
} from '../../services/crmApi'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'

/** Ledger fields shown for each Tally company, in this order. */
export const MAPPING_FIELDS = [
  { key: 'salesLedger', label: 'Sales ledger', required: true, kind: 'ledger', placeholder: 'Sales' },
  { key: 'cgstLedger', label: 'CGST ledger', kind: 'ledger', placeholder: 'CGST' },
  { key: 'sgstLedger', label: 'SGST ledger', kind: 'ledger', placeholder: 'SGST' },
  { key: 'igstLedger', label: 'IGST ledger', kind: 'ledger', placeholder: 'IGST' },
  { key: 'roundOffLedger', label: 'Round-off ledger (optional)', kind: 'ledger', optional: true, placeholder: 'none' },
  { key: 'customerGroup', label: 'Group for new customers', kind: 'group', placeholder: 'Sundry Debtors' },
  { key: 'voucherType', label: 'Voucher type', kind: 'text', placeholder: 'Sales' },
  { key: 'stateCode', label: 'Your GST state code', required: true, kind: 'text', placeholder: 'e.g. 33' },
]

/** Plain status for one paired PC. */
export function agentState(a) {
  if (a.revokedAt) return a.revokedReason === 'uninstalled' ? 'Uninstalled' : 'Revoked'
  if (a.paused) return 'Paused'
  if (!a.online) return 'Offline'
  if (a.tallyReachable === false) return 'Waiting for Tally'
  return 'Online'
}

function when(t) {
  return t ? new Date(t).toLocaleString() : '—'
}

function LedgerField({ field, value, onChange, ledgers, groups }) {
  const options = field.kind === 'ledger' ? ledgers : field.kind === 'group' ? groups : null
  const id = `tally-${field.key}`
  return (
    <label className="block" htmlFor={id}>
      <span className="mb-1 block text-xs font-semibold text-slate-500">{field.label}</span>
      {options && options.length ? (
        <Select id={id} value={value || ''} onChange={(e) => onChange(e.target.value)}>
          <option value="">{field.optional ? '— none —' : `Default (${field.placeholder})`}</option>
          {options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </Select>
      ) : (
        <Input
          id={id}
          value={value || ''}
          placeholder={field.placeholder}
          maxLength={field.key === 'stateCode' ? 2 : 200}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </label>
  )
}

/**
 * Settings → Accounting connection → Tally agent (paid add-on).
 * The installer is downloaded only here; a PC is paired with a one-time code made here.
 */
export function TallyAgentPanel() {
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState('')
  const [pairing, setPairing] = useState(null)
  const [drafts, setDrafts] = useState({})

  const reload = useCallback(async () => {
    try {
      const d = await apiGetTallyAgent()
      setData(d)
      setDrafts(Object.fromEntries((d.companies || []).map((c) => [c.id, { ...c.mapping }])))
    } catch {
      setData({ available: false })
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const companies = useMemo(() => data?.companies || [], [data])

  if (!data) return null
  if (!data.available) {
    return (
      <Card title="Tally agent (Windows)" subtitle="Paid add-on">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Post invoices straight into TallyPrime from the PC where Tally runs. This add-on is not enabled for your
          workspace yet; ask NgenSaaS to turn it on.
        </p>
      </Card>
    )
  }
  if (!data.canManage) return null

  async function run(label, fn) {
    setBusy(label)
    try {
      await fn()
    } catch (e) {
      toast.error(e?.response?.data?.detail || e?.message || 'Something went wrong')
    } finally {
      setBusy('')
    }
  }

  const activeAgents = (data.agents || []).filter((a) => !a.revokedAt)
  const pastAgents = (data.agents || []).filter((a) => a.revokedAt)

  return (
    <Card
      title="Tally agent (Windows)"
      subtitle="Install on the PC where TallyPrime runs; invoices then go straight into Tally"
      data-testid="tally-agent-panel"
    >
      <div className="space-y-6 text-sm">
        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">1 · Download and install</h3>
          <p className="mb-2 text-slate-600 dark:text-slate-300">
            The installer is available only here, to admins of this workspace. It installs a background service and
            opens its setup page.
          </p>
          {data.installer ? (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                disabled={busy === 'download'}
                onClick={() =>
                  run('download', async () => {
                    const name = await apiDownloadTallyAgentInstaller()
                    toast.success(`Downloaded ${name}`)
                  })
                }
                data-testid="tally-agent-download"
              >
                {busy === 'download' ? 'Downloading…' : 'Download for Windows'}
              </Button>
              <span className="text-xs text-slate-500">
                Version {data.installer.version}
                {data.installer.signed ? ' · signed' : ' · preview build, not yet code-signed (Windows may warn)'}
              </span>
            </div>
          ) : (
            <p className="text-amber-700 dark:text-amber-400">The installer is not published yet.</p>
          )}
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">2 · Pair the PC</h3>
          <p className="mb-2 text-slate-600 dark:text-slate-300">
            In the agent's setup page, enter your workspace address and a pairing code. A code works once, for 24
            hours. Uninstalling the agent unpairs the PC; installing again needs a new code from here.
          </p>
          <Button
            type="button"
            variant="secondary"
            disabled={busy === 'code'}
            onClick={() =>
              run('code', async () => {
                setPairing(await apiCreateTallyPairingCode())
              })
            }
            data-testid="tally-agent-pairing-code"
          >
            Make pairing code
          </Button>
          {pairing ? (
            <div className="mt-3 border border-slate-300 p-3 dark:border-slate-600" data-testid="tally-agent-code">
              <div className="text-xs text-slate-500">Pairing code</div>
              <div className="font-mono text-2xl tracking-[0.2em]">{pairing.code}</div>
              <div className="mt-1 text-xs text-slate-500">
                Workspace address: <span className="font-mono">{pairing.workspaceAddress || window.location.origin}</span>
                {' · '}valid until {when(pairing.expiresAt)}
              </div>
            </div>
          ) : null}
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">Paired PCs</h3>
          {activeAgents.length === 0 ? (
            <p className="text-slate-500">No PC is paired yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-700">
                    <th className="py-2 pr-3">PC</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Tally companies open</th>
                    <th className="py-2 pr-3">Version</th>
                    <th className="py-2 pr-3">Last contact</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {activeAgents.map((a) => (
                    <tr key={a.id} className="border-b border-slate-100 dark:border-slate-800" data-testid={`tally-agent-row-${a.id}`}>
                      <td className="py-2 pr-3">{a.machineName || a.name}</td>
                      <td className="py-2 pr-3">{agentState(a)}</td>
                      <td className="py-2 pr-3">{(a.tallyCompanies || []).join(', ') || '—'}</td>
                      <td className="py-2 pr-3">{a.version || '—'}</td>
                      <td className="py-2 pr-3">{when(a.lastSeenAt)}</td>
                      <td className="py-2 text-right whitespace-nowrap">
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() =>
                            run(`pause-${a.id}`, async () => {
                              await apiPauseTallyAgent(a.id, !a.paused)
                              await reload()
                            })
                          }
                        >
                          {a.paused ? 'Resume' : 'Pause'}
                        </Button>{' '}
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => {
                            if (!window.confirm(`Revoke ${a.machineName || 'this PC'}? It stops sending to Tally at once and needs a new pairing code to come back.`)) return
                            void run(`revoke-${a.id}`, async () => {
                              await apiRevokeTallyAgent(a.id)
                              toast.success('PC revoked')
                              await reload()
                            })
                          }}
                        >
                          Revoke
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {pastAgents.length ? (
            <p className="mt-2 text-xs text-slate-500">
              No longer paired: {pastAgents.map((a) => `${a.machineName || a.name} (${agentState(a).toLowerCase()})`).join(', ')}
            </p>
          ) : null}
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">3 · Tally companies and ledgers</h3>
          {companies.length === 0 ? (
            <p className="text-slate-500">
              Companies appear here once a paired PC has TallyPrime open; their ledgers are read from Tally.
            </p>
          ) : (
            <div className="space-y-4">
              {companies.map((c) => {
                const draft = drafts[c.id] || {}
                const ledgers = (c.ledgers || []).map((l) => l.name)
                const groups = [...new Set((c.ledgers || []).map((l) => l.parent).filter(Boolean)), 'Sundry Debtors']
                return (
                  <div key={c.id} className="border border-slate-200 p-3 dark:border-slate-700" data-testid={`tally-company-${c.id}`}>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold">
                        {c.companyName}
                        {c.isDefault ? <span className="ml-2 text-xs font-normal text-slate-500">default</span> : null}
                      </div>
                      {c.problems?.length ? (
                        <span className="text-xs text-amber-700 dark:text-amber-400">Still needed: {c.problems.join(', ')}</span>
                      ) : (
                        <span className="text-xs text-emerald-700 dark:text-emerald-400">Ready</span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {MAPPING_FIELDS.map((f) => (
                        <LedgerField
                          key={f.key}
                          field={f}
                          value={draft[f.key]}
                          ledgers={ledgers}
                          groups={groups}
                          onChange={(v) => setDrafts((d) => ({ ...d, [c.id]: { ...d[c.id], [f.key]: v } }))}
                        />
                      ))}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button
                        type="button"
                        disabled={busy === `save-${c.id}`}
                        onClick={() =>
                          run(`save-${c.id}`, async () => {
                            await apiSaveTallyCompanies([
                              { id: c.id, companyName: c.companyName, isDefault: c.isDefault, mapping: draft },
                            ])
                            toast.success('Saved')
                            await reload()
                          })
                        }
                      >
                        Save
                      </Button>
                      {!c.isDefault ? (
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() =>
                            run(`default-${c.id}`, async () => {
                              await apiSaveTallyCompanies([
                                { id: c.id, companyName: c.companyName, isDefault: true, mapping: draft },
                              ])
                              await reload()
                            })
                          }
                        >
                          Make default
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => {
                          if (!window.confirm(`Remove ${c.companyName} from the list? Nothing in Tally changes.`)) return
                          void run(`del-${c.id}`, async () => {
                            await apiDeleteTallyCompany(c.id)
                            await reload()
                          })
                        }}
                      >
                        Remove
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">Invoices to Tally</h3>
          <div className="flex flex-wrap gap-4" data-testid="tally-agent-queue">
            <span>Waiting: {data.queue?.waiting ?? 0}</span>
            <span>Sending: {data.queue?.inProgress ?? 0}</span>
            <span>Sent today: {data.queue?.sentToday ?? 0}</span>
            <span>Failed: {data.queue?.failed ?? 0}</span>
          </div>
          {(data.failedJobs || []).length ? (
            <ul className="mt-2 space-y-1">
              {data.failedJobs.map((f) => (
                <li key={f.jobId} className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{f.invoiceNumber || f.invoiceId}</span>
                  <span className="text-rose-700 dark:text-rose-400">{f.error || 'Failed'}</span>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      run(`retry-${f.jobId}`, async () => {
                        await apiRetryAccountingOutbox(f.jobId)
                        toast.success('Will be sent again')
                        await reload()
                      })
                    }
                  >
                    Retry
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      </div>
    </Card>
  )
}
