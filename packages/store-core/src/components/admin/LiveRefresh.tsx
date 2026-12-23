'use client'

import { startTransition, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { subscribeAdminEvents } from '@/lib/client/admin-events-client'
import { LIVE_EVENT, LIVE_RELEASED, liveHeld, softHold, watchInteraction } from '@/lib/client/live-refresh'
import { liveConcerns, type LiveRoute } from '@/lib/live/routes'
import { ADMIN_LIVE_ROUTES } from '@/lib/live/routes-admin'
import { CONTROLLER_LIVE_ROUTES } from '@/lib/live/routes-controller'
import { useKitWord } from './kit/dialog'

// Mounted once by the shell. A change to the data behind the page on screen (lib/live/feed.ts) refreshes it in
// place: router.refresh redraws the server-drawn parts (client state, inputs and scroll stay) and LIVE_EVENT
// reloads what client components loaded. At most once per MIN_GAP_MS. A hidden tab waits, and so does a page that is
// held (useLiveHold) or a person in the middle of something (softHold: a drag, a zoom, typing, a selection), looked
// at again every RECHECK_MS. Held past WAITING_MS, a notice offers to update now.

const MIN_GAP_MS = 4000
const RECHECK_MS = 1000
const WAITING_MS = 4000
// Selected text can be left for good: past this the change goes in anyway.
const SELECTION_MAX_MS = 45_000

type Source = (onTables: (tables: string[], ownStore: boolean) => void) => () => void

const adminFrames: Source = on =>
  subscribeAdminEvents(frame => {
    if (frame.kind === 'live') on(frame.tables, true)
  })

// The controller has no shared event stream: its own, reconnecting with backoff and when the tab comes back.
function streamFrames(url: string): Source {
  return on => {
    let es: EventSource | null = null
    let wait = 1000
    let timer: ReturnType<typeof setTimeout> | null = null
    let stopped = false
    const open = () => {
      if (stopped || es || typeof EventSource === 'undefined') return
      es = new EventSource(url)
      es.onopen = () => {
        wait = 1000
      }
      es.onmessage = e => {
        try {
          const frame = JSON.parse(e.data)
          if (frame?.kind === 'live' && Array.isArray(frame.tables)) on(frame.tables, frame.own !== false)
        } catch {
          /* malformed frame */
        }
      }
      es.onerror = () => {
        es?.close()
        es = null
        if (stopped || timer) return
        timer = setTimeout(() => {
          timer = null
          open()
        }, wait)
        wait = Math.min(wait * 2, 30_000)
      }
    }
    const back = () => {
      if (!document.hidden && !es) {
        if (timer) clearTimeout(timer)
        timer = null
        wait = 1000
        open()
      }
    }
    open()
    document.addEventListener('visibilitychange', back)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', back)
      if (timer) clearTimeout(timer)
      es?.close()
    }
  }
}

const APPS: Record<'admin' | 'controller', { routes: LiveRoute[]; source: () => Source }> = {
  admin: { routes: ADMIN_LIVE_ROUTES, source: () => adminFrames },
  controller: { routes: CONTROLLER_LIVE_ROUTES, source: () => streamFrames('/api/controller/live') },
}

// i18n-keys: admin.kit.live.*
function WaitingNotice({ onApply }: { onApply: () => void }) {
  const word = useKitWord()
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4 print:hidden">
      <div className="pointer-events-auto flex items-center gap-3 rounded-full border border-border-default bg-surface-elevated px-4 py-2 text-sm text-foreground shadow-lg">
        <span className="h-2 w-2 shrink-0 rounded-full bg-accent-500" aria-hidden="true" />
        <span>{word('live.waiting', 'This page has new changes')}</span>
        <button type="button" className="font-medium text-accent-500 hover:underline" onClick={onApply}>
          {word('live.apply', 'Update now')}
        </button>
      </div>
    </div>
  )
}

export default function LiveRefresh({ app }: { app: 'admin' | 'controller' }) {
  const router = useRouter()
  const pathname = usePathname()
  const pathRef = useRef(pathname)
  pathRef.current = pathname
  const pending = useRef(new Set<string>())
  // When the oldest change still waiting came in.
  const since = useRef(0)
  const fireRef = useRef<((force?: boolean) => void) | null>(null)
  const [waiting, setWaiting] = useState(false)

  // Changes queued for the page before don't refresh the next one: it loads fresh.
  useEffect(() => {
    pending.current.clear()
    setWaiting(false)
  }, [pathname])

  useEffect(() => {
    const { routes, source } = APPS[app]
    const unwatch = watchInteraction()
    let last = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    const later = (ms: number) => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => fire(), ms)
    }
    const fire = (force = false) => {
      if (timer) clearTimeout(timer)
      timer = null
      if (!pending.current.size || document.hidden) return
      if (!force) {
        const age = Date.now() - since.current
        const soft = softHold()
        if (liveHeld() || (soft && !(soft === 'selection' && age > SELECTION_MAX_MS))) {
          if (age >= WAITING_MS) setWaiting(true)
          return later(RECHECK_MS)
        }
      }
      const tables = [...pending.current]
      pending.current.clear()
      setWaiting(false)
      last = Date.now()
      startTransition(() => router.refresh())
      window.dispatchEvent(new CustomEvent(LIVE_EVENT, { detail: { tables } }))
    }
    fireRef.current = fire
    const schedule = () => {
      if (!timer) later(Math.max(0, last + MIN_GAP_MS - Date.now()))
    }
    const off = source()((tables, ownStore) => {
      if (!liveConcerns(routes, pathRef.current ?? '/', tables, ownStore)) return
      if (!pending.current.size) since.current = Date.now()
      tables.forEach(t => pending.current.add(t))
      schedule()
    })
    const wake = () => {
      if (!document.hidden && pending.current.size) schedule()
    }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener(LIVE_RELEASED, wake)
    return () => {
      off()
      unwatch()
      fireRef.current = null
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener(LIVE_RELEASED, wake)
      if (timer) clearTimeout(timer)
    }
  }, [app, router])

  return waiting ? <WaitingNotice onApply={() => fireRef.current?.(true)} /> : null
}
