'use client'

import { useSyncExternalStore } from 'react'

// Below Tailwind's md breakpoint.
const QUERY = '(max-width: 767px)'

function subscribe(onChange: () => void) {
  const mq = window.matchMedia?.(QUERY)
  mq?.addEventListener?.('change', onChange)
  return () => mq?.removeEventListener?.('change', onChange)
}

const snapshot = () => window.matchMedia?.(QUERY)?.matches ?? false

/** False on the server and until hydrated, so the first client render matches the server's. */
export function useIsMobile(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false)
}
