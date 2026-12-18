/**
 * Enquiry automation API (ADR-0003): draft review inbox, sales channels, auto-approval policies,
 * client contact identifiers, branches and in-app notifications. Thin wrappers over apiClient —
 * the backend enforces tenant scope, roles and draft ownership.
 */
import { apiClient } from './apiClient'

const enc = encodeURIComponent

// ── Draft inbox ───────────────────────────────────────────────────────────────────────────────

export async function apiAutomationSummary() {
  const { data } = await apiClient.get('/api/automation/summary', { skipGlobalLoader: true })
  return data
}

export async function apiListDrafts({ bucket = 'pending', q, salesUserId, limit = 50, offset = 0 } = {}) {
  const params = { bucket, limit, offset }
  if (q) params.q = q
  if (salesUserId) params.salesUserId = salesUserId
  const { data } = await apiClient.get('/api/automation/drafts', { params, skipGlobalLoader: true })
  return data
}

export async function apiGetDraft(id) {
  const { data } = await apiClient.get(`/api/automation/drafts/${enc(id)}`)
  return data
}

export async function apiSaveDraft(id, { version, extracted, clientId }) {
  const { data } = await apiClient.patch(`/api/automation/drafts/${enc(id)}`, { version, extracted, clientId })
  return data
}

export async function apiApproveDraft(id, { version, extracted, clientId } = {}) {
  const { data } = await apiClient.post(`/api/automation/drafts/${enc(id)}/approve`, {
    version,
    extracted,
    clientId,
  })
  return data
}

export async function apiRejectDraft(id, { version, reason }) {
  const { data } = await apiClient.post(`/api/automation/drafts/${enc(id)}/reject`, { version, reason })
  return data
}

export async function apiRequestClarification(id, { version, message }) {
  const { data } = await apiClient.post(`/api/automation/drafts/${enc(id)}/request-clarification`, {
    version,
    message,
  })
  return data
}

// ── Policies + runs ───────────────────────────────────────────────────────────────────────────

export async function apiListPolicies() {
  const { data } = await apiClient.get('/api/automation/policies')
  return data
}

export async function apiSavePolicy(body) {
  const { data } = await apiClient.put('/api/automation/policies', body)
  return data
}

export async function apiDeletePolicy(id) {
  await apiClient.delete(`/api/automation/policies/${enc(id)}`)
}

export async function apiListRuns() {
  const { data } = await apiClient.get('/api/automation/runs', { skipGlobalLoader: true })
  return data
}

// ── Sales channels ────────────────────────────────────────────────────────────────────────────

export async function apiMyChannels() {
  const { data } = await apiClient.get('/api/me/channels')
  return data
}

export async function apiTeamChannels(userId) {
  const { data } = await apiClient.get('/api/automation/channels', { params: userId ? { userId } : {} })
  return data
}

export async function apiRegisterChannel({ channel, identifier, isPrimary }) {
  const { data } = await apiClient.post('/api/me/channels', { channel, identifier, isPrimary })
  return data
}

export async function apiRestartVerification(id) {
  const { data } = await apiClient.post(`/api/me/channels/${enc(id)}/verification`)
  return data
}

export async function apiSetChannelActive(id, active) {
  const { data } = await apiClient.post(`/api/me/channels/${enc(id)}/${active ? 'activate' : 'deactivate'}`)
  return data
}

export async function apiChannelHistory(id) {
  const { data } = await apiClient.get(`/api/me/channels/${enc(id)}/history`)
  return data
}

// ── Client contact identifiers ────────────────────────────────────────────────────────────────

export async function apiListClientIdentifiers(clientId) {
  const { data } = await apiClient.get(`/api/clients/${enc(clientId)}/contact-identifiers`)
  return data
}

export async function apiAddClientIdentifier(clientId, { kind, identifier, contactName }) {
  const { data } = await apiClient.post(`/api/clients/${enc(clientId)}/contact-identifiers`, {
    kind,
    identifier,
    contactName,
  })
  return data
}

export async function apiRemoveClientIdentifier(clientId, identifierId) {
  await apiClient.delete(`/api/clients/${enc(clientId)}/contact-identifiers/${enc(identifierId)}`)
}

// ── Branches ──────────────────────────────────────────────────────────────────────────────────

export async function apiListBranches() {
  const { data } = await apiClient.get('/api/branches')
  return data
}

export async function apiCreateBranch(body) {
  const { data } = await apiClient.post('/api/branches', body)
  return data
}

export async function apiSetUserBranch(userId, branchId) {
  const { data } = await apiClient.put(`/api/users/${enc(userId)}/branch`, { branchId })
  return data
}

// ── Notifications ─────────────────────────────────────────────────────────────────────────────

export async function apiListNotifications({ unread = false, limit = 20 } = {}) {
  const { data } = await apiClient.get('/api/notifications', {
    params: { unread, limit },
    skipGlobalLoader: true,
  })
  return data
}

export async function apiMarkNotificationRead(id) {
  await apiClient.post(`/api/notifications/${enc(id)}/read`, null, { skipGlobalLoader: true })
}

export async function apiMarkAllNotificationsRead() {
  await apiClient.post('/api/notifications/read-all', null, { skipGlobalLoader: true })
}
