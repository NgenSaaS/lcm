import { fetchInvoiceDocumentBlob } from './crmApi'

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = String(reader.result || '')
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl
      resolve(base64 || '')
    }
    reader.onerror = () => reject(reader.error || new Error('Could not read attachment'))
    reader.readAsDataURL(blob)
  })
}

/**
 * @typedef {{ attachInvoicePdf?: boolean, attachBlPdf?: boolean }} InvoiceAttachmentOptions
 */

/**
 * Brevo attachment payloads for an invoice (freight invoice PDF + bill of lading PDF).
 * @param {string} invoiceId
 * @param {InvoiceAttachmentOptions} [options]
 * @returns {Promise<Array<{ name: string, content: string }>>}
 */
export async function loadInvoiceBrevoAttachments(
  invoiceId,
  { attachInvoicePdf = true, attachBlPdf = true } = {},
) {
  if (!invoiceId) return []
  if (!attachInvoicePdf && !attachBlPdf) return []

  const attachments = []
  let invoiceAttached = false
  let blAttached = false

  if (attachInvoicePdf) {
    try {
      const { blob, filename } = await fetchInvoiceDocumentBlob(invoiceId, 'invoice', 'pdf')
      const content = await blobToBase64(blob)
      if (content) {
        attachments.push({ name: filename, content })
        invoiceAttached = true
      }
    } catch (e) {
      throw new Error(e?.message || 'Could not generate invoice PDF for email attachment.')
    }
  }

  if (attachBlPdf) {
    try {
      const { blob, filename } = await fetchInvoiceDocumentBlob(invoiceId, 'bl', 'pdf')
      const content = await blobToBase64(blob)
      if (content) {
        attachments.push({ name: filename, content })
        blAttached = true
      }
    } catch (e) {
      if (!attachInvoicePdf) {
        throw new Error(e?.message || 'Could not generate bill of lading PDF for email attachment.')
      }
      // BL may be unavailable for some records — still send invoice PDF when present.
    }
  }

  if (attachInvoicePdf && !invoiceAttached) {
    throw new Error('Could not generate invoice PDF for email attachment.')
  }
  if (attachBlPdf && !blAttached && !attachInvoicePdf) {
    throw new Error('Could not generate bill of lading PDF for email attachment.')
  }

  return attachments
}
