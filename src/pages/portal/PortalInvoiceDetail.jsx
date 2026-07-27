import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { isApiMode } from '../../services/apiMode'
import { apiPortalInvoice } from '../../services/crmApi'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Skeleton } from '../../components/ui/Skeleton'
import { InvoiceDetailView } from '../../components/detailViews/ReadableEntityDetails'
import { InvoiceDocumentDownloads } from '../invoices/InvoiceDocumentDownloads'
import { toast } from 'sonner'
import { PortalApiRequired } from './PortalApiRequired'

export function PortalInvoiceDetail() {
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
        setRow(await apiPortalInvoice(id))
      } catch (e) {
        toast.error(e?.message || 'Invoice not found')
        setRow(null)
      } finally {
        setLoading(false)
      }
    })()
  }, [id])

  if (!isApiMode()) return <PortalApiRequired title="Invoice" />
  if (loading) return <Skeleton className="h-96" />
  if (!row) {
    return (
      <div className="space-y-4">
        <p className="text-slate-600">Invoice not found.</p>
        <Button to="/portal/invoices" variant="primary">
          Back to invoices
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <Link to="/portal/invoices" className="text-sm font-medium text-[var(--color-va-blue)] hover:underline">
        ← All invoices
      </Link>
      <Card title={`Invoice ${row.invoiceId || row.id}`} accent="from-amber-500 to-slate-800">
        <InvoiceDetailView invoice={row} portalMode />
      </Card>
      {isApiMode() && row.paymentStatus !== 'Paid' ? (
        <Button
          type="button"
          variant="primary"
          onClick={async () => {
            try {
              const { apiPortalInvoicePaymentLink } = await import('../../services/crmApi')
              const link = await apiPortalInvoicePaymentLink(row.id)
              if (link?.paymentUrl) {
                window.open(link.paymentUrl, '_blank', 'noopener,noreferrer')
                toast.success('Opening payment page')
              } else {
                toast.error('Payment is not available yet')
              }
            } catch (e) {
              const d = e?.response?.data?.detail
              toast.error(typeof d === 'string' ? d : e?.message || 'Payment failed')
            }
          }}
        >
          Pay invoice
        </Button>
      ) : null}
      <InvoiceDocumentDownloads invoiceId={row.id} portal />
    </div>
  )
}
