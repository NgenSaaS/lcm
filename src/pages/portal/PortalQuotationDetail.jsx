import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { isApiMode } from '../../services/apiMode'
import { apiPortalQuotation } from '../../services/crmApi'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Skeleton } from '../../components/ui/Skeleton'
import { QuotationDetailView } from '../../components/detailViews/ReadableEntityDetails'
import { toast } from 'sonner'
import { PortalApiRequired } from './PortalApiRequired'

export function PortalQuotationDetail() {
  const { id } = useParams()
  const [row, setRow] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!isApiMode() || !id) {
      setLoading(false)
      return
    }
    void (async () => {
      try {
        setRow(await apiPortalQuotation(id))
      } catch (e) {
        toast.error(e?.message || 'Quotation not found')
        setRow(null)
      } finally {
        setLoading(false)
      }
    })()
  }, [id])

  if (!isApiMode()) return <PortalApiRequired title="Quotation" />
  if (loading) return <Skeleton className="h-96" />
  if (!row) {
    return (
      <div className="space-y-4">
        <p className="text-slate-600">Quotation not found.</p>
        <Button to="/portal/quotations" variant="primary">
          Back to quotations
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <Link to="/portal/quotations" className="text-sm font-medium text-[var(--color-va-blue)] hover:underline">
        ← All quotations
      </Link>
      <Card title={`Quotation ${row.quoteId || row.id}`} accent="from-violet-500 to-slate-800">
        <QuotationDetailView quotation={row} portalMode />
      </Card>
    </div>
  )
}
