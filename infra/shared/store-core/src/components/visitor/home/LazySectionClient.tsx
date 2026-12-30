'use client'

import { createContext, startTransition, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { settle } from '@/components/admin/kit/infinite'
import SectionBoundary from './SectionBoundary'

/** A page's scroll loader: a server action that renders the sections it is given, by id. A missing id draws nothing. */
export type LoadSections = (ids: string[]) => Promise<Record<string, ReactNode>>

// About a screen ahead, so a section is usually in before the visitor reaches it.
export const LAZY_ROOT_MARGIN = '100% 0px'
// Sections that come near together go in one call: server actions run one at a time.
export const LAZY_BATCH_MS = 40
export const LAZY_BATCH_MAX = 6

type Request = (id: string) => Promise<ReactNode>

export function sectionBatcher(load: LoadSections): Request {
  const waiting = new Map<string, Array<(node: ReactNode) => void>>()
  const queue: string[] = []
  let timer: ReturnType<typeof setTimeout> | null = null
  const flush = async () => {
    timer = null
    const ids = queue.splice(0, LAZY_BATCH_MAX)
    if (queue.length) timer = setTimeout(flush, LAZY_BATCH_MS)
    let nodes: Record<string, ReactNode> = {}
    try {
      nodes = (await load(ids)) ?? {}
      // JSX from a server action can still be streaming in (see infinite.tsx).
      await settle(nodes)
    } catch (err) {
      console.error('[home] sections failed to load', ids, err)
    }
    for (const id of ids) {
      const node = nodes[id] ?? null
      for (const done of waiting.get(id) ?? []) done(node)
      waiting.delete(id)
    }
  }
  return id =>
    new Promise(resolve => {
      const list = waiting.get(id)
      if (list) list.push(resolve)
      else {
        waiting.set(id, [resolve])
        queue.push(id)
      }
      if (!timer) timer = setTimeout(flush, LAZY_BATCH_MS)
    })
}

const LazyContext = createContext<Request | null>(null)

/** Gives the LazySections inside it their loader. */
export function LazySections({ load, children }: { load: LoadSections; children: ReactNode }) {
  const [request] = useState(() => sectionBatcher(load))
  return <LazyContext.Provider value={request}>{children}</LazyContext.Provider>
}

/**
 * One section that loads when it comes near the viewport; `children` is its placeholder until then, sized like it so
 * nothing jumps. A section that fails to load or render draws nothing.
 */
export function LazySection({ id, type, children }: { id: string; type?: string; children?: ReactNode }) {
  const request = useContext(LazyContext)
  const ref = useRef<HTMLDivElement>(null)
  const [node, setNode] = useState<ReactNode | undefined>(undefined)
  useEffect(() => {
    const el = ref.current
    if (!request || !el) return
    let live = true
    const fetch = () =>
      request(id).then(n => {
        if (live) startTransition(() => setNode(n ?? null))
      })
    if (typeof IntersectionObserver === 'undefined') {
      fetch()
      return () => {
        live = false
      }
    }
    const io = new IntersectionObserver(
      entries => {
        if (!entries.some(e => e.isIntersecting)) return
        io.disconnect()
        fetch()
      },
      { rootMargin: LAZY_ROOT_MARGIN }
    )
    io.observe(el)
    return () => {
      live = false
      io.disconnect()
    }
  }, [request, id])
  if (node === undefined)
    return (
      <div ref={ref} data-lazy-section={id}>
        {children}
      </div>
    )
  return <SectionBoundary type={type}>{node}</SectionBoundary>
}
