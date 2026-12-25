'use client'

import { startTransition, useEffect, useRef } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { subscribeAdminEvents } from '@/lib/client/admin-events-client'
import { reloadInPlace, restorePlace, savePlace } from '@/lib/client/keep-place'
import {
  LIVE_EVENT, LIVE_RELEASED, liveHeld, newPage, pageUsed, quietFor, softHold, typedFields, unsavedWork, watchInteraction,
} from '@/lib/client/live-refresh'
import { liveConcerns, type LiveRoute } from '@/lib/live/routes'
import { ADMIN_LIVE_ROUTES } from '@/lib/live/routes-admin'
import { CONTROLLER_LIVE_ROUTES } from '@/lib/live/routes-controller'

// Mounted once by the shell. A change to the data behind the page on screen (lib/live/feed.ts) updates it in place
// and never tells the person: LIVE_EVENT reloads what client components loaded, router.refresh redraws the
// server-drawn parts (client state, inputs and scroll stay). At most once per MIN_GAP_MS. A hidden tab waits, and so
// does a page that is held (useLiveHold) or a person in the middle of something (softHold: a drag, a zoom, typing, a
// selection), looked at again every RECHECK_MS. Unsaved work keeps the server-drawn parts still until it is saved.
//
// After a release router.refresh loads the whole page anew, and what is on it is gone. So the stream names the
// server's release, and the page picks the moment itself: while nobody looks, or after QUIET_MS without a touch, and
// never on a page somebody has worked on. That one gets the new release with the next link, as every page does.

const MIN_GAP_MS = 4000
const RECHECK_MS = 1000
// Selected text can be left for good: past this the change goes in anyway.
const SELECTION_MAX_MS = 45_000
const QUIET_MS = 5 * 60_000
const QUIET_CHECK_MS = 30_000
// A page left this soon after router.refresh met a release the stream had not named yet.
const REFRESH_LOAD_MS = 10_000

const RENEWED_KEY = 'live:release'

type Source = (on: { tables: (tables: string[], ownStore: boolean) => void; release: (sha: unknown) => void }) => () => void

const adminFrames: Source = on =>
  subscribeAdminEvents(frame => {
    if (frame.kind === 'live') on.tables(frame.tables, true)
    else if (frame.kind === 'session' && frame.type === 'hello') on.release(frame.release)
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
          if (frame?.kind === 'live' && Array.isArray(frame.tables)) on.tables(frame.tables, frame.own !== false)
          else if (frame?.kind === 'hello') on.release(frame.release)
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

/** Loads the page anew for `release`, once, when nobody would notice. */
function renew(release: string): boolean {
  if (pageUsed() || !(document.hidden || quietFor() >= QUIET_MS) || unsavedWork()) return false
  try {
    if (sessionStorage.getItem(RENEWED_KEY) === release) return false
    sessionStorage.setItem(RENEWED_KEY, release)
  } catch {
    return false
  }
  reloadInPlace(typedFields())
  return true
}

export default function LiveRefresh({ app }: { app: 'admin' | 'controller' }) {
  const router = useRouter()
  const pathname = usePathname()
  const pathRef = useRef(pathname)
  pathRef.current = pathname
  const pending = useRef(new Set<string>())
  // When the oldest change still waiting came in.
  const since = useRef(0)
  // The server-drawn parts are behind the data.
  const behind = useRef(false)

  // Changes queued for the page before don't refresh the next one: it loads fresh.
  useEffect(() => {
    pending.current.clear()
    behind.current = false
    newPage()
  }, [pathname])

  useEffect(() => {
    const { routes, source } = APPS[app]
    const unwatch = watchInteraction()
    const settled = restorePlace()
    let last = 0
    let refreshed = 0
    // The server's release, once it isn't this page's.
    let newer: string | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    let due = 0
    const later = (ms: number) => {
      const at = Date.now() + Math.max(0, ms)
      if (timer && due <= at) return
      if (timer) clearTimeout(timer)
      due = at
      timer = setTimeout(look, at - Date.now())
    }
    const held = () => {
      const soft = softHold()
      return liveHeld() || (!!soft && !(soft === 'selection' && Date.now() - since.current > SELECTION_MAX_MS))
    }
    const look = () => {
      timer = null
      if (newer && renew(newer)) return
      if (document.hidden) return
      if (newer) later(QUIET_CHECK_MS)
      if (!pending.current.size && (newer || !behind.current)) return
      if (held()) return later(RECHECK_MS)
      const now = Date.now()
      if (pending.current.size && now >= last + MIN_GAP_MS) {
        const tables = [...pending.current]
        pending.current.clear()
        last = now
        behind.current = true
        window.dispatchEvent(new CustomEvent(LIVE_EVENT, { detail: { tables } }))
      }
      if (behind.current && !newer && !unsavedWork()) {
        behind.current = false
        refreshed = now
        startTransition(() => router.refresh())
      }
      if (pending.current.size) later(last + MIN_GAP_MS - Date.now())
      if (behind.current && !newer) later(RECHECK_MS)
    }
    const off = source()({
      tables: (tables, ownStore) => {
        if (!liveConcerns(routes, pathRef.current ?? '/', tables, ownStore)) return
        if (!pending.current.size) since.current = Date.now()
        tables.forEach(t => pending.current.add(t))
        later(last + MIN_GAP_MS - Date.now())
      },
      release: sha => {
        const own = process.env.NEXT_PUBLIC_GIT_SHA
        newer = own && typeof sha === 'string' && sha && sha !== own ? sha : null
        if (newer) later(0)
      },
    })
    const wake = () => {
      if (newer || pending.current.size || behind.current) later(0)
    }
    const leaving = () => {
      if (Date.now() - refreshed < REFRESH_LOAD_MS) savePlace(typedFields())
    }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener(LIVE_RELEASED, wake)
    window.addEventListener('pagehide', leaving)
    return () => {
      off()
      unwatch()
      settled()
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener(LIVE_RELEASED, wake)
      window.removeEventListener('pagehide', leaving)
      if (timer) clearTimeout(timer)
    }
  }, [app, router])

  return null
}
