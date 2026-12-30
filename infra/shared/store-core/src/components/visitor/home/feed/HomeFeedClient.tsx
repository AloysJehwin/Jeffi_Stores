'use client'

import { memo, startTransition, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowUp } from 'lucide-react'
import Link from '@/components/i18n/LocaleLink'
import { settle } from '@/components/admin/kit/infinite'
import type { FeedShape } from '@/lib/catalog/home-feed-config'
import { readRecentIds } from '@/components/visitor/recent-ids'
import { FEED_INTRO, FEED_INTRO_TITLE } from './feed-classes'
import FeedSkeleton from './FeedSkeleton'

export interface FeedBatch {
  rows: { key: string; node: ReactNode }[]
  /** Hand back to the next load; null when the catalog has nothing fresh left. */
  next: unknown | null
  /** The next load's rows, for their skeletons. */
  shapes: FeedShape[]
}
/** A server action that draws the feed's next rows. */
export type LoadFeed = (cursor: unknown) => Promise<FeedBatch>

// Rows start loading about a screen and a half before the shopper reaches their skeletons.
export const FEED_ROOT_MARGIN = '0px 0px 150% 0px'

// Rows keep their identity across appends, so earlier rows never re-render.
const FeedItem = memo(function FeedItem({ node }: { node: ReactNode }) {
  return <>{node}</>
})

const PRIMARY = 'ui-btn inline-flex items-center justify-center gap-2 min-h-11 px-6 rounded-xl bg-primary-500 hover:bg-primary-600 text-white text-sm font-semibold transition-colors'
const SECONDARY =
  'ui-btn inline-flex items-center justify-center gap-2 min-h-11 px-5 rounded-xl border border-border-default bg-surface-elevated hover:bg-surface-secondary text-foreground text-sm font-semibold transition-colors'

/**
 * The homepage's endless feed, after the store's own sections. Nothing loads until the page has and the browser is
 * idle; then rows come in from `load` as the shopper scrolls near the end, under skeletons of their own size.
 */
export default function HomeFeedClient({
  load,
  autoLoads,
  firstShapes,
  title = null,
  end = { label: null, href: null },
  backToTop = true,
}: {
  load: LoadFeed
  /** Loads that start on scroll; after these a button asks for more, so the footer can be reached. Null: no button. */
  autoLoads: number | null
  firstShapes: FeedShape[]
  /** The owner's heading above the feed. */
  title?: string | null
  /** The button once everything has been shown, null for none; its nulls keep the built-in wording and link. */
  end?: { label: string | null; href: string | null } | null
  backToTop?: boolean
}) {
  const t = useTranslations('storefront.home.feed')
  const [rows, setRows] = useState<{ key: string; node: ReactNode }[]>([])
  const [shapes, setShapes] = useState(firstShapes)
  const [loads, setLoads] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [done, setDone] = useState(false)
  const [ready, setReady] = useState(false)
  const [near, setNear] = useState(false)
  const cursor = useRef<unknown | null>(null)
  const busy = useRef(false)
  const live = useRef(true)
  const sentinel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])

  // The page's own content first: wait for load, then an idle moment.
  useEffect(() => {
    let cancelled = false
    let idleId: number | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const go = () => {
      if (!cancelled) setReady(true)
    }
    const idle = () => {
      if (typeof window.requestIdleCallback === 'function') idleId = window.requestIdleCallback(go, { timeout: 2000 })
      else timer = setTimeout(go, 200)
    }
    if (document.readyState === 'complete') idle()
    else window.addEventListener('load', idle, { once: true })
    return () => {
      cancelled = true
      window.removeEventListener('load', idle)
      if (idleId !== undefined) window.cancelIdleCallback?.(idleId)
      if (timer) clearTimeout(timer)
    }
  }, [])

  useEffect(() => {
    const el = sentinel.current
    if (!el || done) return
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true)
      return
    }
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: FEED_ROOT_MARGIN })
    io.observe(el)
    return () => io.disconnect()
  }, [done])

  const loadMore = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    setLoading(true)
    setError(false)
    try {
      const res = await load(cursor.current ?? { recent: readRecentIds() })
      // JSX from a server action can still be streaming in (see infinite.tsx).
      await settle(res.rows)
      cursor.current = res.next ?? null
      if (!live.current) return
      // `loading` clears with the rows, so the sentinel can't ask again before they are in.
      startTransition(() => {
        setRows(r => [...r, ...res.rows])
        if (res.shapes.length) setShapes(res.shapes)
        setDone(!res.next)
        setLoads(n => n + 1)
        setLoading(false)
      })
    } catch (err) {
      console.error('[home-feed] load failed', err)
      if (live.current) {
        setError(true)
        setLoading(false)
      }
    } finally {
      busy.current = false
    }
  }, [load])

  const auto = autoLoads === null || loads < autoLoads
  useEffect(() => {
    if (ready && near && auto && !loading && !error && !done) void loadMore()
  }, [ready, near, auto, loading, error, done, loadMore])

  const toTop = () => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' })
  }

  const skeletons = !done && !error && (auto || loading)
  const showEnd = done && rows.length > 0
  const showMore = !done && !error && !auto && !loading
  return (
    <div data-home-feed="" aria-busy={loading}>
      {title && (rows.length > 0 || !done) ? (
        <div className={FEED_INTRO}>
          <h2 className={`ui-heading ${FEED_INTRO_TITLE}`}>{title}</h2>
        </div>
      ) : (
        rows.length > 0 && <h2 className="ui-heading sr-only">{t('label')}</h2>
      )}
      {rows.map(r => (
        <FeedItem key={r.key} node={r.node} />
      ))}
      {/* Watched instead of a marker above it: a shopper who jumps past the skeletons still gets them filled. */}
      <div ref={sentinel} className="min-h-px">
        {skeletons && shapes.map((shape, i) => <FeedSkeleton key={`${loads}-${i}`} shape={shape} index={rows.length + i} />)}
      </div>
      <p className="sr-only" aria-live="polite">
        {loading ? t('loading') : ''}
      </p>
      {(error || showEnd || showMore) && (
        <div className="container mx-auto px-4 py-8 flex flex-col items-center gap-3 text-center">
          {error && (
            <div role="alert" className="flex flex-col items-center gap-3">
              <p className="text-sm text-foreground-muted">{t('failed')}</p>
              <button type="button" onClick={() => void loadMore()} className={PRIMARY}>
                {t('retry')}
              </button>
            </div>
          )}
          {showEnd && (
            <>
              <p className="text-sm text-foreground-muted">{t('end')}</p>
              {end && (
                <Link href={end.href ?? '/products'} className={PRIMARY}>
                  {end.label ?? t('browseAll')}
                </Link>
              )}
            </>
          )}
          {showMore && (
            <button type="button" onClick={() => void loadMore()} className={PRIMARY}>
              {t('keepExploring')}
            </button>
          )}
          {backToTop && rows.length > 0 && (
            <button type="button" onClick={toTop} className={SECONDARY}>
              <ArrowUp className="w-4 h-4" aria-hidden="true" />
              {t('backToTop')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
