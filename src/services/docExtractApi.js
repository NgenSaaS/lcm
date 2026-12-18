import { apiClient } from './apiClient'

/** Multi-file ingest. ZIP or >3 files return HTTP 202 `{ status: queued }`. */
export async function apiDocExtractUploadFiles(files) {
  const form = new FormData()
  for (const f of files) {
    form.append('file', f)
  }
  const { data, status } = await apiClient.post('/api/doc-extract/jobs', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 90_000,
    validateStatus: (s) => (s >= 200 && s < 300) || s === 202,
  })
  return { ...data, httpStatus: status }
}

/** Upload BL/AWB for AI / heuristic extract (legacy single-file alias). */
export async function apiDocExtractUpload(file) {
  const { data } = await apiDocExtractUploadFiles([file])
  return data
}

export async function apiListDocExtractJobs() {
  const { data } = await apiClient.get('/api/doc-extract/jobs')
  return data
}

export async function apiGetDocExtractJob(jobId) {
  const { data } = await apiClient.get(`/api/doc-extract/jobs/${encodeURIComponent(jobId)}`)
  return data
}

export async function apiDocExtractFileBlob(jobId, fileId) {
  const { data } = await apiClient.get(
    `/api/doc-extract/jobs/${encodeURIComponent(jobId)}/files/${encodeURIComponent(fileId)}/content`,
    { responseType: 'blob' },
  )
  return data
}

export async function apiCommitDocExtractFile(jobId, fileId, enquiry) {
  const { data } = await apiClient.post(
    `/api/doc-extract/jobs/${encodeURIComponent(jobId)}/files/${encodeURIComponent(fileId)}/commit`,
    { enquiry },
  )
  return data
}

export async function apiDiscardDocExtractFile(jobId, fileId) {
  const { data } = await apiClient.post(
    `/api/doc-extract/jobs/${encodeURIComponent(jobId)}/files/${encodeURIComponent(fileId)}/discard`,
  )
  return data
}
