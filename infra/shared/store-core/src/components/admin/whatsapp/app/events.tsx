'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react'
import type { SupportEvent } from '@/lib/support/types'

type Handler = (e: SupportEvent) => void
interface Bus {
  subscribe: (fn: Handler) => () => void
  /** Fires after the stream re-opens following a drop (events may have been missed: reload what you show). */
  onReconnect: (fn: () => void) => () => void
}

const Ctx = createContext<Bus | null>(null)
const STREAM = '/api/admin/whatsapp/stream'

/** ONE EventSource for the whole WhatsApp page; children subscribe through useWaEvents. Reconnects with backoff. */
export function WaEventsProvider({ children, url = STREAM }: { children: ReactNode; url?: string }) {
  const handlers = useRef(new Set<Handler>())
  const reconnects = useRef(new Set<() => void>())
  const bus = useMemo<Bus>(
    () => ({
      subscribe: fn => {
        handlers.current.add(fn)
        return () => {
          handlers.current.delete(fn)
        }
      },
      onReconnect: fn => {
        reconnects.current.add(fn)
        return () => {
          reconnects.current.delete(fn)
        }
      },
    }),
    []
  )

  useEffect(() => {
    if (typeof EventSource === 'undefined') return
    let es: EventSource | null = null
    let stopped = false
    let failures = 0
    let dropped = false
    let retry: ReturnType<typeof setTimeout> | null = null
    const open = () => {
      if (stopped) return
      es = new EventSource(url, { withCredentials: true })
      es.onopen = () => {
        failures = 0
        if (dropped) {
          dropped = false
          reconnects.current.forEach(f => f())
        }
      }
      es.onmessage = ev => {
        let d: any
        try {
          d = JSON.parse(ev.data)
        } catch {
          return
        }
        if (!d || d.kind === 'hello') return
        handlers.current.forEach(h => h(d as SupportEvent))
      }
      es.onerror = () => {
        if (es?.readyState !== EventSource.CLOSED) return
        es.close()
        dropped = true
        failures++
        retry = setTimeout(open, Math.min(30_000, 2000 * failures))
      }
    }
    open()
    return () => {
      stopped = true
      es?.close()
      if (retry) clearTimeout(retry)
    }
  }, [url])

  return <Ctx.Provider value={bus}>{children}</Ctx.Provider>
}

/** Calls `handler` for every live event of the page's chats. The latest handler is used; no resubscribe per render. */
export function useWaEvents(handler: Handler) {
  const bus = useContext(Ctx)
  const ref = useRef(handler)
  ref.current = handler
  useEffect(() => bus?.subscribe(e => ref.current(e)), [bus])
}

/** The stable subscribe function (for components that take `subscribe`, like SupportOpsPanel). */
export function useWaSubscribe(): (fn: Handler) => () => void {
  const bus = useContext(Ctx)
  return useCallback((fn: Handler) => (bus ? bus.subscribe(fn) : () => {}), [bus])
}

/** Runs `fn` when the stream came back after a drop. */
export function useWaReconnect(fn: () => void) {
  const bus = useContext(Ctx)
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => bus?.onReconnect(() => ref.current()), [bus])
}
