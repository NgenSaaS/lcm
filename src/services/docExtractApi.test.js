import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./apiClient', () => ({
  apiClient: {
    post: vi.fn(),
    get: vi.fn(),
  },
}))

import { apiClient } from './apiClient'
import { apiDocExtractUploadFiles } from './docExtractApi'

describe('apiDocExtractUploadFiles', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns httpStatus 200 for sync extract', async () => {
    apiClient.post.mockResolvedValue({
      status: 200,
      data: { jobId: 'dxj_1', status: 'needs_review' },
    })
    const out = await apiDocExtractUploadFiles([new File(['%PDF'], 'a.pdf', { type: 'application/pdf' })])
    expect(out.httpStatus).toBe(200)
    expect(out.jobId).toBe('dxj_1')
  })

  it('returns httpStatus 202 for queued extract', async () => {
    apiClient.post.mockResolvedValue({
      status: 202,
      data: { jobId: 'dxj_2', status: 'queued' },
    })
    const out = await apiDocExtractUploadFiles([new File(['%PDF'], 'a.pdf', { type: 'application/pdf' })])
    expect(out.httpStatus).toBe(202)
    expect(out.status).toBe('queued')
  })
})
