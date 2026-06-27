import { apiClient } from './apiClient'

export async function apiDownloadImportTemplate(entityType) {
  const { data } = await apiClient.get(`/api/import-jobs/templates/${entityType}`, {
    responseType: 'blob',
  })
  return data
}

export async function apiUploadImportFile(entityType, file) {
  const form = new FormData()
  form.append('file', file)
  const { data } = await apiClient.post('/api/import-jobs/upload', form, {
    params: { entityType },
    headers: { 'Content-Type': 'multipart/form-data' },
  })
  return data
}

export async function apiListImportJobs(opts = {}) {
  const { data } = await apiClient.get('/api/import-jobs', { params: opts })
  return data
}

export async function apiGetImportJob(id) {
  const { data } = await apiClient.get(`/api/import-jobs/${id}`)
  return data
}

export async function apiDownloadImportRejections(id) {
  const { data } = await apiClient.get(`/api/import-jobs/${id}/rejections`, {
    responseType: 'blob',
  })
  return data
}

export async function apiCancelImportJob(id) {
  const { data } = await apiClient.post(`/api/import-jobs/${id}/cancel`)
  return data
}

export async function apiImportJobMetrics() {
  const { data } = await apiClient.get('/api/import-jobs/metrics')
  return data
}

export function triggerTemplateDownload(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export const IMPORT_ENTITY_TYPES = [
  { id: 'clients', label: 'Clients' },
  { id: 'enquiries', label: 'Enquiries' },
  { id: 'enquiry_line_items', label: 'Enquiry line items' },
  { id: 'quotations', label: 'Quotations' },
  { id: 'invoices', label: 'Invoices' },
  { id: 'bl', label: 'Bill of Lading (BL)' },
]
