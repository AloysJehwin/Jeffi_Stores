'use client'

import { startTransition, useEffect, useRef } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { subscribeAdminEvents } from '@/lib/client/admin-events-client'
import { LIVE_EVENT, LIVE_RELEASED, liveHeld } from '@/lib/client/live-refresh'
import { liveConcerns, type LiveRoute } from '@/lib/live/routes'
import { ADMIN_LIVE_ROUTES } from '@/lib/live/routes-admin'
import { CONTROLLER_LIVE_ROUTES } from '@/lib/live/routes-controller'

// Mounted once by the shell. A change to the data behind the page on screen (lib/live/feed.ts) refreshes it in
// place: router.refresh redraws the server-drawn parts (client state, inputs and scroll stay) and LIVE_EVENT
// reloads what client components loaded. At most once per MIN_GAP_MS; a hidden tab or a held page waits.

const MIN_GAP_MS = 4000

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

export default function LiveRefresh({ app }: { app: 'admin' | 'controller' }) {
  const router = useRouter()
  const pathname = usePathname()
  const pathRef = useRef(pathname)
  pathRef.current = pathname
  const pending = useRef(new Set<string>())

  // Changes queued for the page before don't refresh the next one: it loads fresh.
  useEffect(() => {
    pending.current.clear()
  }, [pathname])

  useEffect(() => {
    const { routes, source } = APPS[app]
    let last = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    const fire = () => {
      timer = null
      if (!pending.current.size || document.hidden || liveHeld()) return
      const tables = [...pending.current]
      pending.current.clear()
      last = Date.now()
      startTransition(() => router.refresh())
      window.dispatchEvent(new CustomEvent(LIVE_EVENT, { detail: { tables } }))
    }
    const schedule = () => {
      if (!timer) timer = setTimeout(fire, Math.max(0, last + MIN_GAP_MS - Date.now()))
    }
    const off = source()((tables, ownStore) => {
      if (!liveConcerns(routes, pathRef.current ?? '/', tables, ownStore)) return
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
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener(LIVE_RELEASED, wake)
      if (timer) clearTimeout(timer)
    }
  }, [app, router])

  return null
}
