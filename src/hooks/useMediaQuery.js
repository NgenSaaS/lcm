import { useSyncExternalStore } from 'react'

function createMediaQueryStore(query) {
  const getSnapshot = () => {
    if (typeof window === 'undefined') return false
    return window.matchMedia(query).matches
  }
  const subscribe = (onChange) => {
    if (typeof window === 'undefined') return () => {}
    const mq = window.matchMedia(query)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }
  return { getSnapshot, subscribe }
}

const lgStore = createMediaQueryStore('(min-width: 1024px)')

/** True at Tailwind `lg` breakpoint (1024px+) — desktop table layout. */
export function useIsLgScreen() {
  return useSyncExternalStore(lgStore.subscribe, lgStore.getSnapshot, () => true)
}
