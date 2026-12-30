'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'

// "Older messages on scroll up" for every conversation view: a sentinel above the oldest message loads the page above
// before the reader reaches it, the message they were looking at stays put, and the view knows whether it is at the
// newest message (for jump-to-latest). Each message row carries data-history-key={id}; that is the scroll anchor.

export const HISTORY_KEY_ATTR = 'data-history-key'
// Start the next page this far before the top is reached.
const AHEAD = '600px 0px 0px 0px'
const NEAR_BOTTOM = 160

export interface OlderHistoryOptions {
  /** The scrolling box; leave out when the page itself scrolls. */
  scrollRef?: RefObject<HTMLElement | null>
  /** Id of the oldest message held. */
  firstKey: string | null
  hasMore: boolean
  /** Fetches and prepends the page above. Resolves true when rows were added; throws or false otherwise. */
  loadOlder: () => Promise<boolean>
  /** False while the newest page is still loading. */
  enabled?: boolean
  /** The conversation; a new one starts clean. */
  resetKey?: string | null
}

export interface OlderHistory {
  sentinelRef: (el: HTMLElement | null) => void
  loading: boolean
  failed: boolean
  /** Load the page above now (the visible button, retry). */
  load: () => void
  atBottom: boolean
  toBottom: (smooth?: boolean) => void
}

type Anchor = { firstKey: string | null; top: number; height: number; scrollTop: number }

const boxOf = (ref?: RefObject<HTMLElement | null>): HTMLElement | null => ref?.current ?? (typeof document !== 'undefined' ? (document.scrollingElement as HTMLElement | null) : null)
const isPage = (box: HTMLElement) => typeof document !== 'undefined' && box === document.scrollingElement
const keyed = (box: HTMLElement, key: string | null) => (key ? box.querySelector<HTMLElement>(`[${HISTORY_KEY_ATTR}="${key.replace(/["\\]/g, '')}"]`) : null)
const topIn = (box: HTMLElement, el: HTMLElement) => el.getBoundingClientRect().top - (isPage(box) ? 0 : box.getBoundingClientRect().top)

export function useOlderHistory({ scrollRef, firstKey, hasMore, loadOlder, enabled = true, resetKey = null }: OlderHistoryOptions): OlderHistory {
  const [sentinel, setSentinel] = useState<HTMLElement | null>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [atBottom, setAtBottom] = useState(true)
  // Bumped after each load so the observer re-checks: a short page can leave the sentinel in view.
  const [round, setRound] = useState(0)
  const busy = useRef(false)
  const anchor = useRef<Anchor | null>(null)
  const live = useRef({ firstKey, hasMore, enabled, loadOlder })
  live.current = { firstKey, hasMore, enabled, loadOlder }

  useEffect(() => {
    anchor.current = null
    busy.current = false
    setLoading(false)
    setFailed(false)
    setAtBottom(true)
  }, [resetKey])

  const load = useCallback(async () => {
    const c = live.current
    if (busy.current || !c.hasMore || !c.enabled) return
    busy.current = true
    setLoading(true)
    setFailed(false)
    const box = boxOf(scrollRef)
    const el = box ? keyed(box, c.firstKey) : null
    anchor.current = box ? { firstKey: c.firstKey, top: el ? topIn(box, el) : 0, height: box.scrollHeight, scrollTop: box.scrollTop } : null
    let added = false
    try {
      added = await c.loadOlder()
    } catch {
      setFailed(true)
    } finally {
      busy.current = false
      if (!added) anchor.current = null
      setLoading(false)
      setRound(r => r + 1)
    }
  }, [scrollRef])

  // The page above is in: put the message that was on top back where it was (idempotent, so a browser's own scroll
  // anchoring doesn't double it).
  useLayoutEffect(() => {
    const a = anchor.current
    if (!a || a.firstKey === firstKey) return
    anchor.current = null
    const box = boxOf(scrollRef)
    if (!box) return
    const el = keyed(box, a.firstKey)
    if (el) box.scrollTop += topIn(box, el) - a.top
    else box.scrollTop = a.scrollTop + (box.scrollHeight - a.height)
  }, [firstKey, scrollRef])
  // A load that added nothing visible leaves no anchor for a later, unrelated change.
  useEffect(() => {
    anchor.current = null
  }, [round])

  useEffect(() => {
    if (!sentinel || !enabled || !hasMore || failed || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(entries => entries.some(e => e.isIntersecting) && void load(), { root: scrollRef?.current ?? null, rootMargin: AHEAD })
    io.observe(sentinel)
    return () => io.disconnect()
  }, [sentinel, enabled, hasMore, failed, load, scrollRef, round, resetKey])

  useEffect(() => {
    const target: HTMLElement | Window | null = scrollRef ? scrollRef.current : typeof window !== 'undefined' ? window : null
    if (!target) return
    const on = () => {
      const box = boxOf(scrollRef)
      if (box) setAtBottom(box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_BOTTOM)
    }
    target.addEventListener('scroll', on, { passive: true })
    return () => target.removeEventListener('scroll', on)
  }, [scrollRef, resetKey, enabled])

  const toBottom = useCallback(
    (smooth = false) => {
      const box = boxOf(scrollRef)
      if (!box) return
      if (smooth && typeof box.scrollTo === 'function') box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' })
      else box.scrollTop = box.scrollHeight
      setAtBottom(true)
    },
    [scrollRef]
  )

  const loadNow = useCallback(() => void load(), [load])
  return { sentinelRef: setSentinel, loading, failed, load: loadNow, atBottom, toBottom }
}
