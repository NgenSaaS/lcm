import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { apiGetComplianceReadiness, apiSearchHsCodes, apiValidateComplianceIds } from '../../services/crmApi'
import { isApiMode } from '../../services/apiMode'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { Badge } from '../../components/ui/Badge'
import { toast } from 'sonner'

export function ComplianceHub() {
  const [gstin, setGstin] = useState('')
  const [iec, setIec] = useState('')
  const [validation, setValidation] = useState(null)
  const [hsQ, setHsQ] = useState('')
  const [hsItems, setHsItems] = useState([])
  const [direction, setDirection] = useState('import')
  const [mode, setMode] = useState('sea')
  const [dg, setDg] = useState(false)
  const [readiness, setReadiness] = useState(null)

  useEffect(() => {
    if (!isApiMode()) return
    void (async () => {
      try {
        setReadiness(await apiGetComplianceReadiness({ direction, mode, dangerousGoods: dg }))
      } catch (e) {
        toast.error(e?.response?.data?.detail || 'Could not load readiness')
      }
    })()
  }, [direction, mode, dg])

  if (!isApiMode()) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-bold">Compliance toolkit</h1>
        <p className="text-sm text-slate-500">Not available in the offline demo.</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Compliance toolkit</h1>
        <p className="mt-1 text-sm text-slate-500">
          Value-added helpers for GSTIN/IEC, HS codes, document readiness, and compliance packs — not ICEGATE
          filing.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="GSTIN / IEC validators" accent="from-slate-700 to-slate-900">
          <div className="space-y-3 text-sm">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-500">GSTIN</span>
              <Input value={gstin} onChange={(e) => setGstin(e.target.value)} placeholder="27AAAAA0000A1Z5" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-500">IEC</span>
              <Input value={iec} onChange={(e) => setIec(e.target.value)} placeholder="10-character IEC" />
            </label>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                void (async () => {
                  try {
                    setValidation(await apiValidateComplianceIds({ gstin, iec }))
                  } catch (e) {
                    toast.error(e?.response?.data?.detail || 'Validation failed')
                  }
                })()
              }}
            >
              Validate
            </Button>
            {validation ? (
              <div className="space-y-1 text-xs">
                <p>
                  GSTIN:{' '}
                  <Badge tone={validation.gstin?.ok ? 'green' : 'red'}>
                    {validation.gstin?.ok ? 'OK' : validation.gstin?.message || 'Invalid'}
                  </Badge>
                </p>
                <p>
                  IEC:{' '}
                  <Badge tone={validation.iec?.ok ? 'green' : 'red'}>
                    {validation.iec?.ok ? 'OK' : validation.iec?.message || 'Invalid'}
                  </Badge>
                </p>
                {validation.strict ? (
                  <p className="text-amber-700 dark:text-amber-300">Strict validation is enabled for this tenant.</p>
                ) : null}
              </div>
            ) : null}
          </div>
        </Card>

        <Card title="HS code helper" subtitle="Local sample catalog (not live DGFT)" accent="from-blue-700 to-slate-900">
          <div className="space-y-3 text-sm">
            <Input
              value={hsQ}
              onChange={(e) => {
                const v = e.target.value
                setHsQ(v)
                void (async () => {
                  try {
                    setHsItems(await apiSearchHsCodes(v))
                  } catch {
                    setHsItems([])
                  }
                })()
              }}
              placeholder="Search by code or keyword"
            />
            <ul className="max-h-56 space-y-1 overflow-auto text-xs">
              {hsItems.map((r) => (
                <li key={r.code} className="border-b border-slate-100 py-1 dark:border-slate-800">
                  <span className="font-mono font-semibold">{r.code}</span> — {r.description}
                </li>
              ))}
            </ul>
          </div>
        </Card>
      </div>

      <Card title="Document readiness matrix" accent="from-amber-600 to-slate-800">
        <div className="mb-4 flex flex-wrap gap-3 text-sm">
          <Select value={direction} onChange={(e) => setDirection(e.target.value)}>
            <option value="import">Import</option>
            <option value="export">Export</option>
          </Select>
          <Select value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="sea">Sea</option>
            <option value="air">Air</option>
            <option value="road">Road</option>
          </Select>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={dg} onChange={(e) => setDg(e.target.checked)} />
            Dangerous goods
          </label>
        </div>
        {readiness ? (
          <>
            <p className="mb-2 text-xs text-slate-500">{readiness.summary}</p>
            <ul className="space-y-1 text-sm">
              {(readiness.documents || []).map((d) => (
                <li key={d.code} className="flex flex-wrap items-center gap-2">
                  <Badge tone={d.level === 'required' ? 'red' : d.level === 'recommended' ? 'yellow' : 'neutral'}>
                    {d.level}
                  </Badge>
                  <span>{d.label}</span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
        <p className="mt-4 text-xs text-slate-500">
          Open an enquiry to download a compliance pack PDF or apply this checklist to a customs job.{' '}
          <Link className="text-[var(--lcm-primary)] hover:underline" to="/enquiries">
            Enquiries
          </Link>
        </p>
      </Card>
    </div>
  )
}
