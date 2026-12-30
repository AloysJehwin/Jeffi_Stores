'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { useAdminHost } from '@/contexts/AdminHostContext'
import { ap } from '@/lib/shared/admin-path'
import { ANCHOR_GO, anchorFromHash, normalizeLabel, queryMatches, splitHref } from '@/lib/admin/search/anchors'
import type { AdminSearchEntry } from '@/lib/admin/search/types'
import { findAnchor, openAround, showAnchor } from './reveal'

interface AnchorsValue {
  /** False outside the shells: copy links render nothing there. */
  active: boolean
  /** The component entries, once loaded. */
  entries: AdminSearchEntry[] | null
  /** Loads them (once); the search calls it on focus. */
  load: () => void
  /** The entry for a section labelled `label` on the page shown now. */
  entryFor: (label: string) => AdminSearchEntry | null
  /** Rings a component of the page shown now. */
  reveal: (entry: AdminSearchEntry) => void
  /** Announces `text` to screen readers. */
  say: (text: string) => void
}

const AnchorsContext = createContext<AnchorsValue>({ active: false, entries: null, load: () => {}, entryFor: () => null, reveal: () => {}, say: () => {} })

export const useAnchors = () => useContext(AnchorsContext)

const WAIT_MS = 10_000
const POLL_MS = 120

interface Target {
  id: string
  /** Un-prefixed or as shown; ap() maps both to the address bar's. */
  path: string
  /** Params the address must hold (a tab); empty for any. */
  query: URLSearchParams
}

/**
 * The component level of the top-bar search and its links (`?tab=…#c=<id>`). Loads the visitor's component entries
 * from `endpoint` when the search opens or the page has a link to follow (otherwise when the browser is idle), and
 * shows the linked component on load and on every client navigation: waits for it, opens what hides it, scrolls to it,
 * rings it and moves focus there.
 */
export default function AnchorProvider({ endpoint, children }: { endpoint: string; children: ReactNode }) {
  const t = useTranslations('admin.kit')
  const locale = useLocale()
  const host = useAdminHost()
  const pathname = usePathname()
  const [entries, setEntries] = useState<AdminSearchEntry[] | null>(null)
  const [said, setSaid] = useState('')
  const started = useRef(false)
  const latest = useRef<AdminSearchEntry[] | null>(null)
  const run = useRef(0)
  const gen = useRef(0)

  // A new endpoint (another store) or language starts over.
  useEffect(() => {
    gen.current++
    started.current = false
    latest.current = null
    setEntries(null)
  }, [endpoint, locale])

  const load = useCallback(() => {
    if (started.current) return
    started.current = true
    const mine = gen.current
    fetch(`${endpoint}${endpoint.includes('?') ? '&' : '?'}l=${encodeURIComponent(locale)}`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : { entries: [] }))
      .then((d: { entries?: AdminSearchEntry[] }) => {
        if (mine !== gen.current) return
        latest.current = d.entries || []
        setEntries(latest.current)
      })
      .catch(() => {
        if (mine === gen.current) started.current = false
      })
  }, [endpoint, locale])

  // Entries of the page shown now; the closest query match (a tab's own link before the bare page's) first.
  const here = useCallback(
    (list: AdminSearchEntry[]) => {
      const search = new URLSearchParams(window.location.search)
      const score = (e: AdminSearchEntry) => (queryMatches(e.href, search) ? [...splitHref(e.href).query].length : -1)
      return list
        .filter(e => e.kind === 'component' && ap(splitHref(e.href).path, host) === window.location.pathname)
        .sort((a, b) => score(b) - score(a))
    },
    [host]
  )

  const entryFor = useCallback(
    (label: string) => {
      const want = normalizeLabel(label)
      return (entries && here(entries).find(e => normalizeLabel(e.label) === want)) || null
    },
    [entries, here]
  )

  const reveal = useCallback(
    (entry: AdminSearchEntry) => {
      const host = findAnchor(entry.label)
      if (!host) return
      openAround(host)
      showAnchor(host)
      setSaid(t('anchors.showing', { label: entry.label }))
    },
    [t]
  )

  // Follows one link: waits for the URL, the entries and the element, then shows it. A newer link cancels it.
  const follow = useCallback(
    (target: Target) => {
      const mine = ++run.current
      const until = Date.now() + WAIT_MS
      load()
      let opened = false
      const tick = () => {
        if (mine !== run.current) return
        const list = latest.current
        const atPage = ap(target.path, host) === window.location.pathname && queryMatches(`?${target.query}`, new URLSearchParams(window.location.search))
        const entry = atPage && list ? here(list).find(e => e.anchor === target.id) : null
        const el = entry ? findAnchor(entry.label) : null
        if (entry && el && (el.getClientRects().length > 0 || opened)) {
          openAround(el)
          // Let an opened section render before scrolling to it.
          window.requestAnimationFrame(() => {
            if (mine !== run.current) return
            showAnchor(el)
            setSaid(t('anchors.showing', { label: entry.label }))
          })
          return
        }
        if (entry && el && !opened) opened = openAround(el)
        // A field inside a collapsed section: open the section first.
        if (entry && !el && entry.section && !opened) {
          const section = here(list!).find(e => e.anchor === entry.section)
          const box = section && findAnchor(section.label)
          if (box) opened = openAround(box)
        }
        if (Date.now() > until) {
          if (entry) setSaid(t('anchors.notFound', { label: entry.label }))
          return
        }
        window.setTimeout(tick, POLL_MS)
      }
      tick()
    },
    [host, here, load, t]
  )

  // The page's own path: ap() leaves an already-prefixed path as it is.
  const followLocation = useCallback(() => {
    const id = anchorFromHash(window.location.hash)
    if (id) follow({ id, path: window.location.pathname, query: new URLSearchParams() })
  }, [follow])

  // On load and on every client navigation.
  useEffect(() => {
    followLocation()
  }, [pathname, followLocation])

  useEffect(() => {
    const onGo = (e: Event) => {
      const href = (e as CustomEvent<{ href?: string }>).detail?.href
      const id = href ? anchorFromHash(`#${href.split('#')[1] || ''}`) : null
      if (!href || !id) return followLocation()
      const { path, query } = splitHref(href)
      follow({ id, path, query })
    }
    window.addEventListener(ANCHOR_GO, onGo)
    window.addEventListener('hashchange', followLocation)
    return () => {
      window.removeEventListener(ANCHOR_GO, onGo)
      window.removeEventListener('hashchange', followLocation)
    }
  }, [follow, followLocation])

  // Copy-link buttons need the list: fetch it once the page has settled.
  useEffect(() => {
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback
    const h = idle ? idle(load) : window.setTimeout(load, 1500)
    return () => {
      if (!idle) window.clearTimeout(h)
    }
  }, [load])

  // Cleared first, so the same words are read again.
  const say = useCallback((text: string) => {
    setSaid('')
    window.setTimeout(() => setSaid(text), 50)
  }, [])

  const value = useMemo(() => ({ active: true, entries, load, entryFor, reveal, say }), [entries, load, entryFor, reveal, say])
  return (
    <AnchorsContext.Provider value={value}>
      {children}
      <div aria-live="polite" role="status" className="sr-only">
        {said}
      </div>
    </AnchorsContext.Provider>
  )
}
