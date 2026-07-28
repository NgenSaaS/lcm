import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  apiApplyComplianceChecklist,
  apiDownloadCompliancePack,
  apiEnquiryComplianceReadiness,
} from '../../services/crmApi'
import { isApiMode } from '../../services/apiMode'
import { Card } from '../ui/Card'
import { Button } from '../ui/Button'
import { Badge } from '../ui/Badge'
import { Skeleton } from '../ui/Skeleton'
import { toast } from 'sonner'
import { useAppStore } from '../../store/useAppStore'
import { selectEnabledModules } from '../../utils/authSession'
import { isModuleEnabled } from '../../utils/tenantModules'

export function EnquiryComplianceCard({ enquiryId }) {
  const enabledModules = useAppStore(selectEnabledModules)
  const toolkitOn = isModuleEnabled(enabledModules, 'compliance_toolkit')
  const customsOn = isModuleEnabled(enabledModules, 'customs_partner')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!toolkitOn || !isApiMode() || !enquiryId) return
    setLoading(true)
    void (async () => {
      try {
        setData(await apiEnquiryComplianceReadiness(enquiryId))
      } catch {
        setData(null)
      } finally {
        setLoading(false)
      }
    })()
  }, [enquiryId, toolkitOn])

  if (!toolkitOn || !isApiMode()) return null

  if (loading && !data) {
    return <Skeleton className="h-32 w-full" />
  }

  if (!data) return null

  const docs = Array.isArray(data.documents) ? data.documents : []
  const dg = data.dg || {}

  return (
    <Card
      title="Document readiness"
      subtitle={data.summary || 'Compliance toolkit'}
      accent="from-amber-600 to-slate-800"
    >
      <div className="mb-3 flex flex-wrap gap-2 text-xs">
        <Badge tone="blue">{data.direction}</Badge>
        <Badge tone="neutral">{data.mode}</Badge>
        {data.dangerousGoods ? <Badge tone="red">DG</Badge> : null}
      </div>
      {dg.active ? (
        <ul className="mb-3 list-disc space-y-1 pl-5 text-xs text-amber-800 dark:text-amber-200">
          {(dg.warnings || []).map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      ) : null}
      <ul className="mb-4 space-y-1 text-sm">
        {docs.map((d) => (
          <li key={d.code} className="flex flex-wrap items-center gap-2">
            <Badge tone={d.level === 'required' ? 'red' : d.level === 'recommended' ? 'yellow' : 'neutral'}>
              {d.level}
            </Badge>
            <span>{d.label}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            void (async () => {
              try {
                await apiDownloadCompliancePack(enquiryId)
                toast.success('Compliance pack downloaded')
              } catch (e) {
                toast.error(e?.response?.data?.detail || 'Download failed')
              }
            })()
          }}
        >
          Download compliance pack PDF
        </Button>
        {customsOn ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              void (async () => {
                try {
                  const res = await apiApplyComplianceChecklist(enquiryId, {})
                  const jobId = res?.job?.id
                  toast.success(jobId ? `Checklist applied (${jobId})` : 'Checklist applied to customs job')
                } catch (e) {
                  toast.error(e?.response?.data?.detail || 'Could not apply checklist')
                }
              })()
            }}
          >
            Apply to customs job
          </Button>
        ) : null}
        <Link className="text-xs text-[var(--lcm-primary)] underline-offset-2 hover:underline" to="/compliance">
          Compliance hub
        </Link>
      </div>
    </Card>
  )
}
