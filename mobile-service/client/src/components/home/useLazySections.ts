import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ListViewToken } from 'react-native'
import { feedItems, type FeedItem } from './SectionRenderer'
import { getHomeSections } from '../../api/home'
import type { HomeAudience, HomeData, HomeModel, HomeSection } from '../../types/home'

// The home shell lists every section but fills only the first; the rest load as they come near the screen (on
// screen or within AHEAD items of it), batched into requests, as the web's LazySection does. A new shell (refresh)
// starts over.

interface Session {
  seen: Set<string>
  queue: Set<string>
  timer: ReturnType<typeof setTimeout> | null
  alive: boolean
}

interface Loaded {
  session: Session
  loaded: Record<string, { section: HomeSection; data: HomeData }>
  failed: Set<string>
}

// The web's LAZY_BATCH_MS and LAZY_BATCH_MAX (store-core LazySectionClient).
const FLUSH_MS = 40
const BATCH_MAX = 6
// About a screen of section placeholders past the last one showing.
const AHEAD = 3

/** For the home FlatList: any part of an item showing counts. */
export const HOME_VIEWABILITY = { itemVisiblePercentThreshold: 1 }

export function useLazySections(shell: HomeModel | undefined, stamp: number, audience: HomeAudience) {
  const session = useMemo<Session>(() => ({ seen: new Set(), queue: new Set(), timer: null, alive: true }), [shell, stamp])
  const [state, setState] = useState<Loaded>({ session, loaded: {}, failed: new Set() })
  const pending = useMemo(() => new Set(shell?.pending ?? []), [shell])

  useEffect(() => {
    session.alive = true
    return () => {
      session.alive = false
      if (session.timer) clearTimeout(session.timer)
      session.timer = null
      // Queued but never sent: free them, so a remount asks again.
      for (const id of session.queue) session.seen.delete(id)
      session.queue.clear()
    }
  }, [session])

  const request = useCallback(
    (id: string) => {
      if (!pending.has(id) || session.seen.has(id)) return
      session.seen.add(id)
      session.queue.add(id)
      if (session.timer) return
      const flush = () => {
        session.timer = null
        const ids = [...session.queue].slice(0, BATCH_MAX)
        for (const sid of ids) session.queue.delete(sid)
        if (session.queue.size) session.timer = setTimeout(flush, FLUSH_MS)
        const apply = (got: HomeModel | null) =>
          setState(prev => {
            const base = prev.session === session ? prev : { session, loaded: {}, failed: new Set<string>() }
            const loaded = { ...base.loaded }
            const failed = new Set(base.failed)
            const byId = new Map((got?.sections ?? []).map(s => [s.id, s]))
            for (const sid of ids) {
              const section = byId.get(sid)
              if (got && section) loaded[sid] = { section, data: got.data }
              else failed.add(sid)
            }
            return { session, loaded, failed }
          })
        getHomeSections(ids, audience).then(
          got => session.alive && apply(got),
          () => session.alive && apply(null)
        )
      }
      session.timer = setTimeout(flush, FLUSH_MS)
    },
    [session, pending, audience]
  )

  const current = state.session === session ? state : null
  const loaded = current?.loaded
  const failed = current?.failed

  const items = useMemo<FeedItem[]>(() => {
    if (!shell) return []
    const sections = shell.sections.filter(s => !failed?.has(s.id)).map(s => loaded?.[s.id]?.section ?? s)
    return feedItems(sections, s => loaded?.[s.id]?.data ?? shell.data, { pending: s => pending.has(s.id) && !loaded?.[s.id] })
  }, [shell, pending, loaded, failed])

  // The last item showing, from the list's viewability; the pending ones up to AHEAD past it are asked for.
  const lastShown = useRef(-1)
  const latest = useRef({ items, request })
  latest.current = { items, request }
  const askNear = useCallback(() => {
    const { items: list, request: ask } = latest.current
    const end = Math.min(list.length - 1, lastShown.current + AHEAD)
    for (let i = 0; i <= end; i++) {
      const it = list[i]
      if (it.type === 'pending') ask(it.section.id)
    }
  }, [])
  // Sections that load or drop out move the rest up: look again.
  useEffect(askNear, [items, request, askNear])
  // FlatList wants the same function for its whole life.
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    lastShown.current = viewableItems.reduce((m, v) => Math.max(m, v.index ?? -1), -1)
    askNear()
  }).current

  return { items, onViewableItemsChanged }
}
