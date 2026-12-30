'use client'

import { useCallback, useMemo, useRef } from 'react'
import type { SupportEvent } from '@/lib/support/types'

type Listener = (e: SupportEvent) => void
export interface SupportBus {
  subscribe: (fn: Listener) => () => void
  emit: (e: SupportEvent) => void
}

/** A tiny event bus: the open conversation emits its chat's live events, the info pane (a sibling) listens. */
export function useSupportBus(): SupportBus {
  const listeners = useRef(new Set<Listener>())
  const subscribe = useCallback((fn: Listener) => {
    listeners.current.add(fn)
    return () => {
      listeners.current.delete(fn)
    }
  }, [])
  const emit = useCallback((e: SupportEvent) => listeners.current.forEach(l => l(e)), [])
  return useMemo(() => ({ subscribe, emit }), [subscribe, emit])
}
