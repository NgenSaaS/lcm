import { apiClient } from './apiClient'
import { withRequestLoading } from './requestLoading'

/** @returns {Promise<object>} */
export async function apiLogin(email, password, { mfaCode, mfaToken } = {}) {
  const { data } = await apiClient.post('/api/auth/login', {
    email,
    ...(password ? { password } : {}),
    ...(mfaCode ? { mfaCode } : {}),
    ...(mfaToken ? { mfaToken } : {}),
  })
  return data
}

/** Super admin: start impersonating a user of the same workspace → one-time hand-off code. */
export async function apiStartImpersonation(userId) {
  const { data } = await apiClient.post(`/api/users/${encodeURIComponent(userId)}/impersonate`)
  return data
}

/** Super admin: the open impersonation, if any → `{ active: {id, target, expiresAt} | null }`. */
export async function apiGetActiveImpersonation() {
  const { data } = await apiClient.get('/api/users/impersonation', { skipGlobalLoader: true })
  return data
}

/** Super admin: end the open impersonation from their own tab. */
export async function apiEndOwnImpersonation() {
  const { data } = await apiClient.delete('/api/users/impersonation')
  return data
}

/** Impersonation tab: swap the hand-off code (the browser's own session must be present). */
export async function apiExchangeImpersonation(code) {
  const { data } = await apiClient.post('/api/auth/impersonation/exchange', { code }, { skipGlobalLoader: true })
  return data
}

/** Impersonation tab: end this impersonation. */
export async function apiEndImpersonation() {
  const { data } = await apiClient.post('/api/auth/impersonation/end', null, { skipGlobalLoader: true })
  return data
}

export async function apiLogout() {
  try {
    await apiClient.post('/api/auth/logout', null, { skipGlobalLoader: true })
  } catch {
    /* ignore — clear client session anyway */
  }
}

export async function apiRefreshSession() {
  const { data } = await apiClient.post('/api/auth/refresh')
  return data
}

export async function apiFetchMe({ signal, headers, timeout = 10_000 } = {}) {
  const { data } = await apiClient.get('/api/auth/me', {
    skipGlobalLoader: true,
    signal,
    timeout,
    ...(headers ? { headers } : {}),
  })
  // Axios leaves non-JSON 200 bodies as strings (SPA HTML on a bad base URL).
  if (!data || typeof data !== 'object' || Array.isArray(data) || !(data.id || data.email)) {
    const err = new Error('Invalid session response')
    err.code = 'ERR_INVALID_ME'
    throw err
  }
  return data
}

export async function apiChangePassword(currentPassword, newPassword) {
  const { data } = await apiClient.post('/api/auth/change-password', {
    currentPassword,
    newPassword,
  })
  return data
}

/** @param {'app'|'client'|'all'} [category] */
export async function apiListUsers(
  category = 'all',
  { limit = DEFAULT_LIST_PAGE_SIZE, offset = 0, cursor } = {},
) {
  const { data } = await apiClient.get('/api/users', {
    params: listParams({ limit, offset, cursor, category }),
  })
  return unwrapListPage(data)
}

export async function apiGetDashboardSummary() {
  const { data } = await apiClient.get('/api/analytics/dashboard', { skipGlobalLoader: true })
  return data
}

/** UX-05: follow-ups due, new enquiries, quotes waiting for a reply, enquiries expiring soon. */
export async function apiGetMyDay() {
  const { data } = await apiClient.get('/api/analytics/my-day', { skipGlobalLoader: true })
  return data
}

/** @param {{ preset?: string, from?: string, to?: string, salesUserId?: string }} params */
export async function apiGetReportsBundle(params = {}) {
  const { salesUserId, ...rest } = params
  const { data } = await apiClient.get('/api/analytics/reports', {
    params: {
      ...rest,
      ...(salesUserId ? { salesUserId } : {}),
    },
    skipGlobalLoader: true,
  })
  return data
}

export const DEFAULT_LIST_PAGE_SIZE = 100

/**
 * @typedef {{ items: object[], total: number, limit: number, offset: number, hasMore?: boolean, nextCursor?: string | null }} ListPage
 */

/** @param {unknown} data @returns {ListPage} */
export function unwrapListPage(data) {
  if (data && typeof data === 'object' && Array.isArray(data.items)) {
    const total = Number(data.total) || data.items.length
    const hasMore = Boolean(data.hasMore ?? data.has_more)
    const nextCursor = data.nextCursor ?? data.next_cursor ?? null
    return {
      items: data.items,
      total,
      limit: Number(data.limit) || DEFAULT_LIST_PAGE_SIZE,
      offset: Number(data.offset) || 0,
      hasMore: hasMore || (nextCursor != null && nextCursor !== ''),
      nextCursor: nextCursor || null,
    }
  }
  const arr = Array.isArray(data) ? data : []
  return { items: arr, total: arr.length, limit: DEFAULT_LIST_PAGE_SIZE, offset: 0, hasMore: false, nextCursor: null }
}

function listParams({ limit = DEFAULT_LIST_PAGE_SIZE, offset = 0, cursor, category, clientId } = {}) {
  const params = { limit, offset }
  if (cursor) params.cursor = cursor
  if (category != null) params.category = category
  if (clientId) params.clientId = clientId
  return params
}

export async function apiListClients({ limit = DEFAULT_LIST_PAGE_SIZE, offset = 0, cursor, signal } = {}) {
  const { data } = await apiClient.get('/api/clients', {
    params: listParams({ limit, offset, cursor }),
    signal,
    skipGlobalLoader: true,
  })
  return unwrapListPage(data)
}

export async function apiListEnquiries({
  limit = DEFAULT_LIST_PAGE_SIZE,
  offset = 0,
  cursor,
  clientId,
  signal,
} = {}) {
  const { data } = await apiClient.get('/api/enquiries', {
    params: listParams({ limit, offset, cursor, clientId }),
    signal,
    skipGlobalLoader: true,
  })
  return unwrapListPage(data)
}

export async function apiListQuotations({
  limit = DEFAULT_LIST_PAGE_SIZE,
  offset = 0,
  cursor,
  clientId,
  signal,
} = {}) {
  const { data } = await apiClient.get('/api/quotations', {
    params: listParams({ limit, offset, cursor, clientId }),
    signal,
    skipGlobalLoader: true,
  })
  return unwrapListPage(data)
}

export async function apiListInvoices({ limit = DEFAULT_LIST_PAGE_SIZE, offset = 0, cursor, signal } = {}) {
  const { data } = await apiClient.get('/api/invoices', {
    params: listParams({ limit, offset, cursor }),
    signal,
    skipGlobalLoader: true,
  })
  return unwrapListPage(data)
}

/** Shell only — counts, settings, staff users (no bulk CRM list payloads). */
export async function apiBootstrapLight() {
  const { data: shell } = await apiClient.get('/api/app/shell', { skipGlobalLoader: true })
  return {
    users: shell?.users || [],
    brevoSettings: shell?.brevoSettings || {},
    uiSettings: shell?.uiSettings || {},
    appBranding: shell?.appBranding || {},
    appearance: shell?.appearance || null,
    emailTemplates: shell?.emailTemplates || [],
    crmCounts: shell?.counts || {},
    listPageSize: shell?.listPageSize || DEFAULT_LIST_PAGE_SIZE,
  }
}

/** Login bootstrap: shell + first client page (dropdowns); other lists load on demand. */
export async function apiBootstrap() {
  const shell = await apiBootstrapLight()
  const pageSize = shell.listPageSize
  const clients = await apiListClients({ limit: pageSize, offset: 0 })
  return {
    ...shell,
    clients: clients.items,
    enquiries: [],
    quotations: [],
    invoices: [],
  }
}

export async function apiGetPublicBranding() {
  const { data } = await apiClient.get('/api/public/branding', { skipGlobalLoader: true })
  return data
}

/** Platform control-plane — list SaaS tenants (requires isPlatformAdmin). */
export async function apiListPlatformTenants({
  limit = DEFAULT_LIST_PAGE_SIZE,
  offset = 0,
  signal,
} = {}) {
  const { data } = await apiClient.get('/api/platform/tenants', {
    params: listParams({ limit, offset }),
    signal,
    skipGlobalLoader: true,
  })
  return unwrapListPage(data)
}

export async function apiListAuthSessions({
  limit = DEFAULT_LIST_PAGE_SIZE,
  offset = 0,
  signal,
} = {}) {
  const { data } = await apiClient.get('/api/auth/sessions', {
    params: listParams({ limit, offset }),
    signal,
    skipGlobalLoader: true,
  })
  return unwrapListPage(data)
}

export async function apiListPlatformModules() {
  const { data } = await apiClient.get('/api/platform/modules', { skipGlobalLoader: true })
  return data
}

/** The platform's own workspace: `{ workspace: {id, slug, name, loginUrl} | null }`. */
export async function apiGetPlatformWorkspace() {
  const { data } = await apiClient.get('/api/platform/workspace', { skipGlobalLoader: true })
  return data
}

/** Create the platform workspace; the caller becomes its super admin. */
/** Move this (workspace-less) platform admin account into the platform workspace. */
export async function apiJoinPlatformWorkspace() {
  const { data } = await apiClient.post('/api/platform/workspace/join')
  return data
}

export async function apiCreatePlatformWorkspace(body) {
  const { data } = await apiClient.post('/api/platform/workspace', body)
  return data
}

export async function apiCreatePlatformTenant(body) {
  const { data } = await apiClient.post('/api/platform/tenants', body)
  return data
}

export async function apiUpdatePlatformTenant(tenantId, body) {
  const { data } = await apiClient.patch(`/api/platform/tenants/${tenantId}`, body)
  return data
}

export async function apiListPlatformTenantAdmins(tenantId) {
  const { data } = await apiClient.get(`/api/platform/tenants/${tenantId}/admins`)
  return data
}

export async function apiCreatePlatformTenantAdmin(tenantId, body) {
  const { data } = await apiClient.post(`/api/platform/tenants/${tenantId}/admins`, body)
  return data
}

export async function apiSetPlatformAdminAccess(tenantId, userId, isPlatformAdmin) {
  const { data } = await apiClient.patch(
    `/api/platform/tenants/${tenantId}/admins/${userId}/platform-access`,
    { isPlatformAdmin },
  )
  return data
}

export async function apiExportPlatformTenant(tenantId) {
  const { data } = await apiClient.post(`/api/platform/tenants/${tenantId}/export`)
  return data
}

export async function apiListAuditRequests(statusFilter) {
  const { data } = await apiClient.get('/api/platform/audit-requests', {
    params: statusFilter ? { status_filter: statusFilter } : undefined,
    skipGlobalLoader: true,
  })
  return data
}

export async function apiApproveAuditRequest(requestId) {
  const { data } = await apiClient.post(`/api/platform/audit-requests/${requestId}/approve`)
  return data
}

export async function apiRejectAuditRequest(requestId, reason = '') {
  const { data } = await apiClient.post(`/api/platform/audit-requests/${requestId}/reject`, {
    reason,
  })
  return data
}

export async function apiListContactInquiries(statusFilter) {
  const { data } = await apiClient.get('/api/platform/contact-inquiries', {
    params: statusFilter ? { status: statusFilter } : undefined,
    skipGlobalLoader: true,
  })
  return data
}

export async function apiPatchContactInquiry(inquiryId, body) {
  const { data } = await apiClient.patch(
    `/api/platform/contact-inquiries/${encodeURIComponent(inquiryId)}`,
    body,
  )
  return data
}

export async function apiListAuditEvents({
  limit = DEFAULT_LIST_PAGE_SIZE,
  offset = 0,
  signal,
} = {}) {
  const { data } = await apiClient.get('/api/settings/audit-events', {
    params: listParams({ limit, offset }),
    signal,
    skipGlobalLoader: true,
  })
  return unwrapListPage(data)
}

export async function apiListCustomsJobs({ limit = DEFAULT_LIST_PAGE_SIZE, offset = 0, signal } = {}) {
  const { data } = await apiClient.get('/api/integrations/customs/jobs', {
    params: listParams({ limit, offset }),
    signal,
    skipGlobalLoader: true,
  })
  return unwrapListPage(data)
}

export async function apiGetCustomsJob(jobId) {
  const { data } = await apiClient.get(`/api/integrations/customs/jobs/${jobId}`)
  return data
}

export async function apiCreateCustomsJob(body) {
  const { data } = await apiClient.post('/api/integrations/customs/jobs', body)
  return data
}

export async function apiPatchCustomsJob(jobId, body) {
  const { data } = await apiClient.patch(`/api/integrations/customs/jobs/${jobId}`, body)
  return data
}

export async function apiHandoffCustomsJob(jobId) {
  const { data } = await apiClient.post(`/api/integrations/customs/jobs/${jobId}/handoff`)
  return data
}

export async function apiGetCustomsPartnerSettings() {
  const { data } = await apiClient.get('/api/integrations/customs/settings')
  return data
}

export async function apiPutCustomsPartnerSettings(body) {
  const { data } = await apiClient.put('/api/integrations/customs/settings', body)
  return data
}

export async function apiGetAccountingSettings() {
  const { data } = await apiClient.get('/api/integrations/accounting/settings')
  return data
}

export async function apiPutAccountingSettings(body) {
  const { data } = await apiClient.put('/api/integrations/accounting/settings', body)
  return data
}

export async function apiGetAccountingHealth() {
  const { data } = await apiClient.get('/api/integrations/accounting/health')
  return data
}

export async function apiGetAccountingOutbox({ limit = 50, status } = {}) {
  const { data } = await apiClient.get('/api/integrations/accounting/outbox', {
    params: { limit, ...(status ? { status } : {}) },
  })
  return data
}

export async function apiRetryAccountingOutbox(jobId) {
  const { data } = await apiClient.post(
    `/api/integrations/accounting/outbox/${encodeURIComponent(jobId)}/retry`,
  )
  return data
}

export async function apiStartQuickBooksOAuth() {
  const { data } = await apiClient.get('/api/integrations/accounting/oauth/quickbooks/start')
  return data
}

export async function apiDisconnectQuickBooks() {
  const { data } = await apiClient.post('/api/integrations/accounting/oauth/quickbooks/disconnect')
  return data
}

export async function apiStartZohoOAuth(dataCenter = 'in') {
  const { data } = await apiClient.get('/api/integrations/accounting/oauth/zoho/start', {
    params: { dataCenter },
  })
  return data
}

export async function apiDisconnectZoho() {
  const { data } = await apiClient.post('/api/integrations/accounting/oauth/zoho/disconnect')
  return data
}

export async function apiStartXeroOAuth() {
  const { data } = await apiClient.get('/api/integrations/accounting/oauth/xero/start')
  return data
}

export async function apiDisconnectXero() {
  const { data } = await apiClient.post('/api/integrations/accounting/oauth/xero/disconnect')
  return data
}

export async function apiValidateComplianceIds(body) {
  const { data } = await apiClient.post('/api/compliance/validate', body)
  return data
}

export async function apiListLocationOverrides() {
  const { data } = await apiClient.get('/api/locations/overrides', { skipGlobalLoader: true })
  return data
}

export async function apiCreateLocationOverride({ kind, countryCode, name }) {
  const { data } = await apiClient.post('/api/locations/overrides', {
    kind,
    countryCode,
    name,
  })
  return data
}

export async function apiDeleteLocationOverride(id) {
  const { data } = await apiClient.delete(`/api/locations/overrides/${encodeURIComponent(id)}`)
  return data
}

export async function apiSearchHsCodes(q = '') {
  const { data } = await apiClient.get('/api/compliance/hs-codes', {
    params: { q: q || undefined, limit: 20 },
    skipGlobalLoader: true,
  })
  return Array.isArray(data?.items) ? data.items : []
}

export async function apiGetComplianceReadiness({ direction = 'import', mode = 'sea', dangerousGoods = false } = {}) {
  const { data } = await apiClient.get('/api/compliance/readiness', {
    params: { direction, mode, dangerousGoods },
    skipGlobalLoader: true,
  })
  return data
}

export async function apiEnquiryComplianceReadiness(enquiryId) {
  const { data } = await apiClient.get(`/api/compliance/enquiries/${enquiryId}/readiness`, {
    skipGlobalLoader: true,
  })
  return data
}

export async function apiApplyComplianceChecklist(enquiryId, body) {
  const { data } = await apiClient.post(`/api/compliance/enquiries/${enquiryId}/apply-checklist`, body)
  return data
}

export async function apiDownloadCompliancePack(enquiryId) {
  const { data } = await apiClient.get(`/api/compliance/enquiries/${enquiryId}/pack.pdf`, {
    responseType: 'blob',
  })
  const url = window.URL.createObjectURL(data)
  const a = document.createElement('a')
  a.href = url
  a.download = `compliance-pack-${enquiryId}.pdf`
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.URL.revokeObjectURL(url)
}

export async function apiGetOnboarding() {
  const { data } = await apiClient.get('/api/app/onboarding', { skipGlobalLoader: true })
  return data
}

export async function apiPatchOnboarding(body) {
  const { data } = await apiClient.patch('/api/app/onboarding', body)
  return data
}

export async function apiActivateInvite({ token, password, name = '' }) {
  const { data } = await apiClient.post('/api/app/invites/activate', { token, password, name })
  return data
}

export async function apiCreateInvite(body) {
  const { data } = await apiClient.post('/api/app/invites', body)
  return data
}

export async function apiGetCrmBranding() {
  const { data } = await apiClient.get('/api/settings/branding')
  return data || {}
}

/** @param {import('./appBranding.js').AppBranding} body */
export async function apiPutCrmBranding(body) {
  const { data } = await apiClient.put('/api/settings/branding', body)
  return data || {}
}

function filenameFromDisposition(headerVal) {
  if (!headerVal || typeof headerVal !== 'string') return null
  const mUtf = headerVal.match(/filename\*=(?:UTF-8'')?([^;]+)/i)
  if (mUtf?.[1]) {
    try {
      return decodeURIComponent(mUtf[1].trim().replace(/^"(.*)"$/, '$1'))
    } catch {
      return mUtf[1].replace(/^"(.*)"$/, '$1')
    }
  }
  const m = headerVal.match(/filename="([^"]+)"/i) || headerVal.match(/filename=([^;\s]+)/i)
  return m?.[1] ? m[1].replace(/^"(.*)"$/, '$1') : null
}

/** Best-effort message when `responseType: 'blob'` returns JSON errors. */
async function messageFromAxiosError(err) {
  const d = err?.response?.data
  if (d instanceof Blob) {
    try {
      const t = await d.text()
      const j = JSON.parse(t)
      if (typeof j.detail === 'string') return j.detail
      if (Array.isArray(j.detail)) return j.detail.map((x) => x.msg || JSON.stringify(x)).join(', ')
    } catch {
      /* ignore */
    }
  }
  if (typeof d?.detail === 'string') return d.detail
  return err?.message || 'Request failed'
}

/** @param {'invoice' | 'bl' | 'awb' | 'cmr'} kind */
export async function fetchInvoiceDocumentBlob(invoiceId, kind, format = 'pdf', variant) {
  const params = { format }
  if (variant) params.variant = variant
  const path = `/api/invoices/${encodeURIComponent(invoiceId)}/documents/${kind}`
  const res = await apiClient.get(path, { params, responseType: 'blob' })
  const ct = res.headers['content-type'] || ''
  if (ct.includes('application/json')) {
    const t = await res.data.text()
    let j
    try {
      j = JSON.parse(t)
    } catch {
      throw new Error(t.slice(0, 200) || 'Download failed')
    }
    const msg = typeof j.detail === 'string' ? j.detail : 'Download failed'
    throw new Error(msg)
  }
  const name =
    filenameFromDisposition(res.headers['content-disposition']) ||
    `${kind}-${invoiceId}.${format === 'doc' ? 'docx' : 'pdf'}`
  return { blob: res.data, filename: name }
}

/** @param {'invoice' | 'bl' | 'awb' | 'cmr'} kind */
export async function downloadInvoiceDocument(invoiceId, kind, format = 'pdf', variant) {
  try {
    const { blob, filename } = await fetchInvoiceDocumentBlob(invoiceId, kind, format, variant)
    const url = URL.createObjectURL(blob)
    try {
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
    } finally {
      URL.revokeObjectURL(url)
    }
  } catch (e) {
    const msg = await messageFromAxiosError(e)
    throw new Error(msg)
  }
}

export async function apiCreateClient(body) {
  const { data } = await apiClient.post('/api/clients', body)
  return data
}

export async function apiUpdateClient(id, body) {
  const { data } = await apiClient.put(`/api/clients/${id}`, body)
  return data
}

/** @returns {Promise<string|null>} id to undo the delete with (header `X-Undo-Id`) */
export async function apiDeleteClient(id) {
  const res = await apiClient.delete(`/api/clients/${id}`)
  return res?.headers?.['x-undo-id'] || null
}

export async function apiCreateEnquiry(body) {
  const { data } = await apiClient.post('/api/enquiries', body)
  return data
}

export async function apiUpdateEnquiry(id, body) {
  const { data } = await apiClient.put(`/api/enquiries/${id}`, body)
  return data
}

/** @returns {Promise<string|null>} id to undo the delete with (header `X-Undo-Id`) */
export async function apiDeleteEnquiry(id) {
  const res = await apiClient.delete(`/api/enquiries/${id}`)
  return res?.headers?.['x-undo-id'] || null
}

export async function apiCreateQuotation(body) {
  const { data } = await apiClient.post('/api/quotations', body)
  return data
}

export async function apiUpdateQuotation(id, body) {
  const { data } = await apiClient.put(`/api/quotations/${id}`, body)
  return data
}

/** @returns {Promise<string|null>} id to undo the delete with (header `X-Undo-Id`) */
export async function apiDeleteQuotation(id) {
  const res = await apiClient.delete(`/api/quotations/${id}`)
  return res?.headers?.['x-undo-id'] || null
}

export async function apiCreateInvoice(body) {
  const { data } = await apiClient.post('/api/invoices', body)
  return data
}

export async function apiUpdateInvoice(id, body) {
  const { data } = await apiClient.put(`/api/invoices/${id}`, body)
  return data
}

/** @returns {Promise<string|null>} id to undo the delete with (header `X-Undo-Id`) */
export async function apiDeleteInvoice(id) {
  const res = await apiClient.delete(`/api/invoices/${id}`)
  return res?.headers?.['x-undo-id'] || null
}

/** @returns {Promise<object>} single invoice (view shape) */
export async function apiFetchInvoice(id) {
  const { data } = await apiClient.get(`/api/invoices/${encodeURIComponent(id)}`)
  return data
}

/** Create Razorpay freight payment link for outstanding balance. */
export async function apiCreateInvoicePaymentLink(invoiceId) {
  const { data } = await apiClient.post(
    `/api/invoices/${encodeURIComponent(invoiceId)}/payment-link`,
  )
  return data
}

/** Download GL CSV export (blob). */
export async function apiExportInvoicesGlCsv({ paid = 'all', dateFrom, dateTo } = {}) {
  const { data } = await apiClient.get('/api/invoices/export/gl.csv', {
    params: {
      paid,
      ...(dateFrom ? { dateFrom } : {}),
      ...(dateTo ? { dateTo } : {}),
    },
    responseType: 'blob',
  })
  return data
}

/** Portal: create payment link for own invoice. */
export async function apiPortalInvoicePaymentLink(invoiceId) {
  const { data } = await apiClient.post(
    `/api/portal/invoices/${encodeURIComponent(invoiceId)}/payment-link`,
  )
  return data
}

/** FedEx/DHL track; optionally apply mapped status to a shipment. */
export async function apiTrackCarrier({
  carrier,
  trackingNumber,
  shipmentId,
  applyToShipment = true,
} = {}) {
  const { data } = await apiClient.post('/api/integrations/carriers/track', {
    carrier,
    trackingNumber,
    shipmentId,
    applyToShipment,
  })
  return data
}

/** Carrier intel — provider config snapshot. */
export async function apiCarrierIntelProviders() {
  const { data } = await apiClient.get('/api/integrations/carrier-intel/providers')
  return data
}

/** Subscribe ocean container tracking via Vizion. */
export async function apiVizionSubscribe({
  shipmentId,
  containerId,
  billOfLading,
  carrierScac,
} = {}) {
  const { data } = await apiClient.post('/api/integrations/vizion/subscribe', {
    shipmentId,
    containerId,
    billOfLading,
    carrierScac,
  })
  return data
}

/** Indicative / live rate search (SeaRates or CargoAi). */
export async function apiRatesSearch(body) {
  const { data } = await apiClient.post('/api/integrations/rates/search', body)
  return data
}

/** Refresh AIS / flight position for a shipment. */
export async function apiRefreshShipmentPosition({ shipmentId, provider } = {}) {
  const { data } = await apiClient.post('/api/integrations/positions/refresh', {
    shipmentId,
    provider,
  })
  return data
}

/** CargoAi air schedules. */
export async function apiCargoAiSchedules(body) {
  const { data } = await apiClient.post('/api/integrations/cargoai/schedules', body)
  return data
}

/** CargoAi gated book — confirm must be true. */
export async function apiCargoAiBook(body) {
  const { data } = await apiClient.post('/api/integrations/cargoai/book', body)
  return data
}

export { apiDocExtractUpload } from './docExtractApi'

export async function apiFetchQuotation(id) {
  const { data } = await apiClient.get(`/api/quotations/${encodeURIComponent(id)}`)
  return data
}

export async function apiFetchEnquiry(id) {
  const { data } = await apiClient.get(`/api/enquiries/${encodeURIComponent(id)}`)
  return data
}

export async function apiFetchClient(id) {
  const { data } = await apiClient.get(`/api/clients/${encodeURIComponent(id)}`)
  return data
}

export async function apiCreateUser(body) {
  const { data } = await apiClient.post('/api/users', body)
  return data
}

export async function apiFetchUser(id) {
  const { data } = await apiClient.get(`/api/users/${encodeURIComponent(id)}`)
  return data
}

export async function apiUpdateUser(id, body) {
  const { data } = await apiClient.put(`/api/users/${id}`, body)
  return data
}

export async function apiDeleteUser(id) {
  await apiClient.delete(`/api/users/${id}`)
}

export async function apiGetBrevoSettings() {
  const { data } = await apiClient.get('/api/settings/brevo')
  return data
}

export async function apiPutBrevoSettings(body) {
  const { data } = await apiClient.put('/api/settings/brevo', body)
  return data
}

export async function apiPutUiSettings(body) {
  const { data } = await apiClient.put('/api/settings/ui', body)
  return data
}

export async function apiGetUiSettings() {
  const { data } = await apiClient.get('/api/settings/ui', { skipGlobalLoader: true })
  return data
}

export async function apiGetAppearanceSettings() {
  const { data } = await apiClient.get('/api/settings/appearance', { skipGlobalLoader: true })
  return data
}

export async function apiPutAppearanceSettings(body) {
  const { data } = await apiClient.put('/api/settings/appearance', body)
  return data
}

export async function apiCreateEmailTemplate(body) {
  const { data } = await apiClient.post('/api/email-templates', body)
  return data
}

export async function apiUpdateEmailTemplate(id, body) {
  const { data } = await apiClient.put(`/api/email-templates/${id}`, body)
  return data
}

export async function apiDeleteEmailTemplate(id) {
  await apiClient.delete(`/api/email-templates/${id}`)
}

/**
 * Public quotation respond (no auth).
 * @param {string} baseUrl - same as VITE_API_BASE_URL (no trailing slash)
 */
export async function apiPublicQuotationRespond(baseUrl, quotationId, token, action) {
  const b = String(baseUrl).replace(/\/$/, '')
  const res = await withRequestLoading(() =>
    fetch(`${b}/api/public/quotations/${quotationId}/respond`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, action }),
    }),
  )
  const text = await res.text()
  let json
  try {
    json = text ? JSON.parse(text) : {}
  } catch {
    json = { detail: text }
  }
  if (!res.ok) {
    const err = new Error(typeof json.detail === 'string' ? json.detail : res.statusText)
    err.status = res.status
    err.body = json
    throw err
  }
  return json
}

/** Send Brevo email via server proxy (uses server BREVO_API_KEY). */
export async function apiBrevoSend(payload) {
  const { data } = await apiClient.post('/api/brevo/send', { payload })
  return data
}

/** Share invoice via Brevo with PDFs built server-side (avoids 413 on large attachments). */
export async function apiShareInvoiceBrevo(invoiceId, body) {
  const { data } = await apiClient.post(`/api/invoices/${encodeURIComponent(invoiceId)}/share/brevo`, body)
  return data
}

export async function apiDemoDataStatus() {
  const { data } = await apiClient.get('/api/admin/demo-data/status')
  return data
}

/**
 * @param {boolean} replace - if true, removes existing sample_* rows first
 * @param {{ codeConventions?: object, codeCounters?: object } | null} [docNumbering] - optional UI document numbering (matches Settings → Document numbering)
 */
export async function apiSeedDemoData(replace = false, docNumbering = null) {
  const body = { replace, ...(docNumbering && typeof docNumbering === 'object' ? docNumbering : {}) }
  const { data } = await apiClient.post('/api/admin/demo-data/seed', body)
  return data
}

export async function apiRemoveDemoData() {
  const { data } = await apiClient.delete('/api/admin/demo-data')
  return data
}

/** @returns {Promise<object[]>} */
export async function apiPortalShipments() {
  const { data } = await apiClient.get('/api/portal/shipments')
  return data
}

/** @param {string} trackingPublicId */
export async function apiPortalShipmentDetail(trackingPublicId) {
  const { data } = await apiClient.get(
    `/api/portal/shipments/${encodeURIComponent(trackingPublicId)}`,
  )
  return data
}

export async function apiPortalEnquiries() {
  const { data } = await apiClient.get('/api/portal/enquiries')
  return data
}

export async function apiPortalEnquiry(id) {
  const { data } = await apiClient.get(`/api/portal/enquiries/${encodeURIComponent(id)}`)
  return data
}

export async function apiPortalQuotations() {
  const { data } = await apiClient.get('/api/portal/quotations')
  return data
}

export async function apiPortalQuotation(id) {
  const { data } = await apiClient.get(`/api/portal/quotations/${encodeURIComponent(id)}`)
  return data
}

export async function apiPortalInvoices() {
  const { data } = await apiClient.get('/api/portal/invoices')
  return data
}

export async function apiPortalInvoice(id) {
  const { data } = await apiClient.get(`/api/portal/invoices/${encodeURIComponent(id)}`)
  return data
}

export async function apiPortalReportsData() {
  const { data } = await apiClient.get('/api/portal/reports/data')
  return data
}

/** @param {'invoice' | 'bl'} kind */
export async function downloadPortalInvoiceDocument(invoiceId, kind, format = 'pdf', variant) {
  const params = { format }
  if (variant) params.variant = variant
  const path = `/api/portal/invoices/${encodeURIComponent(invoiceId)}/documents/${kind}`
  try {
    const res = await apiClient.get(path, { params, responseType: 'blob' })
    const ct = res.headers['content-type'] || ''
    if (ct.includes('application/json')) {
      const t = await res.data.text()
      let j
      try {
        j = JSON.parse(t)
      } catch {
        throw new Error(t.slice(0, 200) || 'Download failed')
      }
      const msg = typeof j.detail === 'string' ? j.detail : 'Download failed'
      throw new Error(msg)
    }
    const name =
      filenameFromDisposition(res.headers['content-disposition']) ||
      `${kind}-${invoiceId}.${format === 'doc' ? 'docx' : 'pdf'}`
    const url = URL.createObjectURL(res.data)
    try {
      const a = document.createElement('a')
      a.href = url
      a.download = name
      document.body.appendChild(a)
      a.click()
      a.remove()
    } finally {
      URL.revokeObjectURL(url)
    }
  } catch (e) {
    const msg = await messageFromAxiosError(e)
    throw new Error(msg)
  }
}

export async function apiListShipments({ limit = DEFAULT_LIST_PAGE_SIZE, offset = 0, cursor } = {}) {
  const { data } = await apiClient.get('/api/shipments', { params: listParams({ limit, offset, cursor }) })
  return unwrapListPage(data)
}

/** @deprecated use apiListShipments */
export async function apiAdminShipments() {
  return (await apiListShipments()).items
}

/** @param {string} id - shipment row id
 * @param {object} body - camelCase: statusCode, locationLabel, latitude, longitude
 */
export async function apiPatchShipment(id, body) {
  const { data } = await apiClient.patch(`/api/shipments/${id}`, body)
  return data
}

/** Records deleted in the last 30 days that can still be restored. */
export async function apiListRecentlyDeleted() {
  const { data } = await apiClient.get('/api/recently-deleted')
  return data
}

/** Put a deleted record back. @returns {Promise<{entityType: string, entityId: string}>} */
export async function apiRestoreDeleted(undoId) {
  const { data } = await apiClient.post(`/api/recently-deleted/${encodeURIComponent(undoId)}/restore`)
  return data
}

/** Monthly targets and progress. @param {string} [month] e.g. '2026-11' (default: this month) */
export async function apiGetTargets(month) {
  const { data } = await apiClient.get('/api/targets', { params: month ? { month } : {} })
  return data
}

/**
 * Save targets (managers only). Fields left out are unchanged; null or '' clears one.
 * @param {{ month: string, team?: object, people?: Array<{ userId: string, targets: object }> }} body
 */
export async function apiSaveTargets(body) {
  const { data } = await apiClient.put('/api/targets', body)
  return data
}

/** Settings → Document numbering (server-side, whole workspace). */
export async function apiGetDocumentNumbering() {
  const { data } = await apiClient.get('/api/settings/document-numbering')
  return data
}

/** @param {{ modules: Record<string, object> }} body changed fields per document type */
export async function apiSaveDocumentNumbering(body) {
  const { data } = await apiClient.put('/api/settings/document-numbering', body)
  return data
}

// ── TallyPrime Windows agent (paid add-on) ───────────────────────────────────────────────────

export async function apiGetTallyAgent() {
  const { data } = await apiClient.get('/api/integrations/tally-agent')
  return data
}

export async function apiCreateTallyPairingCode() {
  const { data } = await apiClient.post('/api/integrations/tally-agent/pairing-codes')
  return data
}

/** Installer download: only through the signed-in workspace (never a public file). */
export async function apiDownloadTallyAgentInstaller() {
  try {
    const res = await apiClient.get('/api/integrations/tally-agent/download', { responseType: 'blob' })
    const name =
      filenameFromDisposition(res.headers?.['content-disposition']) || 'NgenSaaS-Tally-Agent.msi'
    const url = window.URL.createObjectURL(res.data)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.URL.revokeObjectURL(url)
    return name
  } catch (e) {
    throw new Error((await messageFromAxiosError(e)) || 'Download failed')
  }
}

export async function apiRevokeTallyAgent(agentId) {
  const { data } = await apiClient.post(
    `/api/integrations/tally-agent/agents/${encodeURIComponent(agentId)}/revoke`,
  )
  return data
}

export async function apiPauseTallyAgent(agentId, paused) {
  const { data } = await apiClient.post(
    `/api/integrations/tally-agent/agents/${encodeURIComponent(agentId)}/pause`,
    { paused },
  )
  return data
}

export async function apiSaveTallyCompanies(companies) {
  const { data } = await apiClient.put('/api/integrations/tally-agent/companies', { companies })
  return data
}

export async function apiDeleteTallyCompany(companyId) {
  await apiClient.delete(`/api/integrations/tally-agent/companies/${encodeURIComponent(companyId)}`)
}

/** Queue one invoice for the accounting connection (Tally: optionally a specific company). */
export async function apiSendInvoiceToAccounting(invoiceId, { tallyCompanyId } = {}) {
  const { data } = await apiClient.post(
    `/api/integrations/accounting/sync/invoices/${encodeURIComponent(invoiceId)}`,
    null,
    { params: tallyCompanyId ? { tallyCompanyId } : {} },
  )
  return data
}
