import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { isApiMode } from '../../services/apiMode'
import { apiPortalEnquiry } from '../../services/crmApi'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Skeleton } from '../../components/ui/Skeleton'
import { EnquiryDetailView } from '../../components/detailViews/ReadableEntityDetails'
import { toast } from 'sonner'
import { PortalApiRequired } from './PortalApiRequired'

export function PortalEnquiryDetail() {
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
        setRow(await apiPortalEnquiry(id))
      } catch (e) {
        toast.error(e?.message || 'Enquiry not found')
        setRow(null)
      } finally {
        setLoading(false)
      }
    })()
  }, [id])

  if (!isApiMode()) return <PortalApiRequired title="Enquiry" />
  if (loading) return <Skeleton className="h-96" />
  if (!row) {
    return (
      <div className="space-y-4">
        <p className="text-slate-600">Enquiry not found.</p>
        <Button to="/portal/enquiries" variant="primary">
          Back to enquiries
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <Link to="/portal/enquiries" className="text-sm font-medium text-[var(--color-va-blue)] hover:underline">
        ← All enquiries
      </Link>
      <Card title={`Enquiry ${row.enquiryId || row.id}`} accent="from-blue-600 to-slate-800">
        <EnquiryDetailView enquiry={row} portalMode />
      </Card>
    </div>
  )
}
