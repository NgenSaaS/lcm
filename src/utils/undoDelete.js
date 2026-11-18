import { toast } from 'sonner'
import { useAppStore } from '../store/useAppStore'

const NOUN = { client: 'Client', enquiry: 'Enquiry', quotation: 'Quotation', invoice: 'Invoice' }

/**
 * After a delete: "Enquiry deleted · Undo" for 10 seconds. Undo puts the record back.
 * @param {'client'|'enquiry'|'quotation'|'invoice'} entityType
 * @param {{ undoId?: string|null, removed?: object|null } | undefined} result  what the store delete returned
 * @param {() => unknown} [onRestored]  e.g. reload the list from the server
 */
export function toastDeletedWithUndo(entityType, result, onRestored) {
  const noun = NOUN[entityType] || 'Record'
  toast.success(`${noun} deleted`, {
    duration: 10_000,
    description: result?.undoId ? 'You can also restore it from Recently deleted for 30 days.' : undefined,
    action: {
      label: 'Undo',
      onClick: () => {
        void (async () => {
          try {
            await useAppStore.getState().restoreDeleted({ entityType, ...(result || {}) })
            toast.success(`${noun} restored`)
            await onRestored?.()
          } catch (e) {
            const d = e?.response?.data?.detail
            toast.error(typeof d === 'string' ? d : e?.message || 'Could not restore')
          }
        })()
      },
    },
  })
}
