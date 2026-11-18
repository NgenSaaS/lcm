import { useMemo, useState } from 'react'
import { useAppStore } from '../../store/useAppStore'
import { Button } from '../ui/Button'
import { SendBrevoEmailModal } from '../email/SendBrevoEmailModal'
import {
  buildClientEmailContext,
  buildEnquiryEmailContext,
  buildInternalEnquiryEmailContext,
  buildQuotationEmailContext,
  buildInternalQuotationEmailContext,
  buildInvoiceEmailContext,
  buildInternalInvoiceEmailContext,
} from '../../services/emailPlaceholders'
import { toast } from 'sonner'
import { getPublicSiteOrigin } from '../../services/publicSiteUrl'
import { isApiMode } from '../../services/apiMode'
import { loadInvoiceBrevoAttachments } from '../../services/invoiceEmailAttachments'

function entityShareDeepLink(kind, id) {
  if (!id) return ''
  if (kind === 'enquiry') return `/enquiries/${id}`
  if (kind === 'quotation') return `/quotations/${id}`
  if (kind === 'client') return `/clients/${id}`
  if (kind === 'invoice') return `/invoices/${id}`
  return `/invoices/${id}`
}

/**
 * Print, email (Brevo), and copy deep-link for list detail modals.
 * Toolbar stays outside `.crm-print-root` so it does not appear in print.
 *
 * `printRootRef` should point at the `.crm-print-root` node (clone is moved to `document.body` for reliable printing).
 */
export function EntityShareToolbar({ kind, record, client, enquiry, printRootRef }) {
  const [mailOpen, setMailOpen] = useState(false)
  const [mailKey, setMailKey] = useState(0)
  const authUser = useAppStore((s) => s.auth.user)
  const brevoSettings = useAppStore((s) => s.brevoSettings)

  const sender = useMemo(
    () => ({
      name: authUser?.name,
      email: authUser?.email,
      company: brevoSettings.organizationName,
    }),
    [authUser?.name, authUser?.email, brevoSettings.organizationName],
  )

  const shareUrl = useMemo(() => {
    if (!record?.id) return ''
    const origin = getPublicSiteOrigin() || (typeof window !== 'undefined' ? window.location.origin : '')
    if (!origin) return ''
    return `${origin}${entityShareDeepLink(kind, record.id)}`
  }, [kind, record?.id])

  const defaultMailTo = useMemo(() => {
    if (kind === 'enquiry') return record?.contactEmail?.trim() || client?.email?.trim() || ''
    return client?.contactPersonEmail?.trim() || client?.email?.trim() || ''
  }, [kind, record, client])

  const mailExternal = useMemo(() => {
    if (!record) return null
    if (kind === 'enquiry') return buildEnquiryEmailContext({ enquiry: record, client, sender })
    if (kind === 'quotation')
      return buildQuotationEmailContext({
        quotation: record,
        client,
        enquiry: enquiry || null,
        sender,
        respondBaseUrl: getPublicSiteOrigin(),
        includeClientActions: true,
      })
    if (kind === 'client') return buildClientEmailContext({ client: record, sender })
    if (kind === 'invoice') return buildInvoiceEmailContext({ invoice: record, client, sender })
    return null
  }, [kind, record, client, enquiry, sender])

  const mailInternal = useMemo(() => {
    if (!record) return null
    if (kind === 'enquiry') return buildInternalEnquiryEmailContext({ enquiry: record, client, sender })
    if (kind === 'quotation')
      return buildInternalQuotationEmailContext({
        quotation: record,
        client,
        enquiry: enquiry || null,
        sender,
        respondBaseUrl: getPublicSiteOrigin(),
      })
    if (kind === 'client') return buildClientEmailContext({ client: record, sender })
    if (kind === 'invoice') return buildInternalInvoiceEmailContext({ invoice: record, client, sender })
    return null
  }, [kind, record, client, enquiry, sender])

  const serverInvoiceShareId =
    kind === 'invoice' && record?.id && isApiMode() ? record.id : undefined

  const attachmentLoader = useMemo(() => {
    if (kind !== 'invoice' || !record?.id || isApiMode()) return undefined
    const invoiceId = record.id
    return (options) => loadInvoiceBrevoAttachments(invoiceId, options)
  }, [kind, record?.id])

  function handlePrint() {
    const source = printRootRef?.current ?? document.querySelector('[data-crm-print-root]')
    if (!source) {
      toast.error('Nothing to print')
      return
    }

    const surface = document.createElement('div')
    surface.className = 'crm-print-surface'
    surface.appendChild(source.cloneNode(true))

    const mql = window.matchMedia('print')
    let finished = false
    const onAfterPrint = () => teardown()
    const onMqlChange = () => {
      if (!mql.matches) teardown()
    }
    function teardown() {
      if (finished) return
      finished = true
      document.documentElement.classList.remove('crm-print-surface-active')
      surface.remove()
      window.removeEventListener('afterprint', onAfterPrint)
      mql.removeEventListener('change', onMqlChange)
    }

    document.body.appendChild(surface)
    document.documentElement.classList.add('crm-print-surface-active')
    window.addEventListener('afterprint', onAfterPrint)
    mql.addEventListener('change', onMqlChange)

    requestAnimationFrame(() => {
      try {
        window.print()
      } catch {
        teardown()
      }
    })
  }

  async function copyUrl() {
    if (!shareUrl) {
      toast.error('No link available')
      return
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl)
      } else {
        throw new Error('no clipboard')
      }
      toast.success('Link copied — paste to share this record')
    } catch {
      try {
        const ta = document.createElement('textarea')
        ta.value = shareUrl
        ta.setAttribute('readonly', '')
        ta.style.position = 'fixed'
        ta.style.left = '-9999px'
        document.body.appendChild(ta)
        ta.select()
        const ok = document.execCommand('copy')
        ta.remove()
        if (ok) toast.success('Link copied — paste to share this record')
        else throw new Error('execCommand failed')
      } catch {
        toast.error('Could not copy — copy the link manually from the address bar after opening the record')
      }
    }
  }

  const mailCategory =
    kind === 'invoice'
      ? 'invoice'
      : kind === 'quotation'
        ? 'quotation'
        : kind === 'client'
          ? 'client_email'
          : 'enquiry'
  const allowToggle = kind !== 'client'
  const canEmail = Boolean(record && mailExternal && mailInternal)

  return (
    <div className="no-print mb-4 flex flex-wrap gap-2 border-b border-slate-200 pb-4 dark:border-slate-700">
      <Button type="button" variant="outline" onClick={handlePrint}>
        Print
      </Button>
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          setMailKey((k) => k + 1)
          setMailOpen(true)
        }}
      >
        Share via Brevo
      </Button>
      <Button type="button" variant="outline" onClick={() => void copyUrl()}>
        Share as URL
      </Button>
      {canEmail ? (
        <SendBrevoEmailModal
          key={mailKey}
          open={mailOpen}
          onClose={() => setMailOpen(false)}
          category={mailCategory}
          placeholderContext={mailExternal}
          placeholderContextInternal={mailInternal}
          allowAudienceToggle={allowToggle}
          defaultTo={defaultMailTo}
          attachmentLoader={attachmentLoader}
          serverInvoiceShareId={serverInvoiceShareId}
          showInvoiceAttachmentOptions={Boolean(serverInvoiceShareId || attachmentLoader)}
          title={
            kind === 'invoice'
              ? 'Send invoice by e-mail'
              : kind === 'quotation'
                ? 'Send quotation by e-mail'
                : kind === 'client'
                  ? 'E-mail this client'
                  : 'Share enquiry by e-mail'
          }
        />
      ) : null}
    </div>
  )
}
