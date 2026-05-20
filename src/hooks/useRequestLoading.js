import { useSyncExternalStore } from 'react'
import {
  REQUEST_LOADING_IDLE_SNAPSHOT,
  getRequestLoadingSnapshot,
  subscribeRequestLoading,
} from '../services/requestLoading'

/** Subscribe to global API / fetch loading state. */
export function useRequestLoading() {
  return useSyncExternalStore(
    subscribeRequestLoading,
    getRequestLoadingSnapshot,
    () => REQUEST_LOADING_IDLE_SNAPSHOT,
  )
}
