/**
 * Offline mutation staging + 409 conflict helpers (NFR 5.2).
 * Payloads cache locally when network drops during POST/PUT/DELETE.
 */
import { getApiClient } from '../api/client'
import { loadMutationQueue, saveMutationQueue } from '../auth/secureTokens'

export type MutationMethod = 'POST' | 'PUT' | 'DELETE' | 'PATCH'

export type StagedMutation = {
  id: string
  method: MutationMethod
  path: string
  body?: unknown
  /** Concurrency stamp sent to server for conflict detection */
  updatedAt?: string | null
  createdAt: string
  retries: number
}

function uid() {
  return `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

async function readQueue(): Promise<StagedMutation[]> {
  try {
    const raw = await loadMutationQueue()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

async function writeQueue(items: StagedMutation[]) {
  await saveMutationQueue(JSON.stringify(items))
}

export async function stageMutation(
  input: Omit<StagedMutation, 'id' | 'createdAt' | 'retries'>,
): Promise<StagedMutation> {
  const item: StagedMutation = {
    ...input,
    id: uid(),
    createdAt: new Date().toISOString(),
    retries: 0,
  }
  const q = await readQueue()
  q.push(item)
  await writeQueue(q)
  return item
}

export async function listStagedMutations() {
  return readQueue()
}

export async function removeStagedMutation(id: string) {
  const q = await readQueue()
  await writeQueue(q.filter((m) => m.id !== id))
}

export type FlushResult = {
  flushed: number
  failed: StagedMutation[]
  conflicts: StagedMutation[]
}

/** Replay staged writes when connectivity returns. */
export async function flushMutationQueue(): Promise<FlushResult> {
  const q = await readQueue()
  if (!q.length) return { flushed: 0, failed: [], conflicts: [] }
  const client = getApiClient()
  const remaining: StagedMutation[] = []
  const conflicts: StagedMutation[] = []
  const failed: StagedMutation[] = []
  let flushed = 0

  for (const m of q) {
    try {
      const headers: Record<string, string> = {}
      if (m.updatedAt) headers['If-Unmodified-Since'] = m.updatedAt
      if (m.updatedAt) headers['X-Record-Updated-At'] = m.updatedAt

      if (m.method === 'DELETE') {
        await client.delete(m.path, { headers, data: m.body })
      } else if (m.method === 'POST') {
        await client.post(m.path, m.body, { headers })
      } else if (m.method === 'PATCH') {
        await client.patch(m.path, m.body, { headers })
      } else {
        await client.put(m.path, m.body, { headers })
      }
      flushed += 1
    } catch (err: any) {
      if (err?.isConflict || err?.status === 409 || err?.response?.status === 409) {
        conflicts.push(m)
      } else if (!err?.response) {
        // still offline
        remaining.push({ ...m, retries: m.retries + 1 })
      } else {
        failed.push({ ...m, retries: m.retries + 1 })
      }
    }
  }

  await writeQueue([...remaining, ...conflicts, ...failed])
  return { flushed, failed, conflicts }
}

export type ConflictChoice = 'overwrite' | 'discard'

export async function resolveConflict(
  mutation: StagedMutation,
  choice: ConflictChoice,
): Promise<void> {
  if (choice === 'discard') {
    await removeStagedMutation(mutation.id)
    return
  }
  // Overwrite cloud — retry without concurrency stamp
  const client = getApiClient()
  if (mutation.method === 'DELETE') {
    await client.delete(mutation.path, { data: mutation.body })
  } else if (mutation.method === 'POST') {
    await client.post(mutation.path, mutation.body)
  } else if (mutation.method === 'PATCH') {
    await client.patch(mutation.path, mutation.body)
  } else {
    await client.put(mutation.path, {
      ...(typeof mutation.body === 'object' && mutation.body ? mutation.body : {}),
      forceOverwrite: true,
    })
  }
  await removeStagedMutation(mutation.id)
}
