'use client'

import { useEffect, useId, useState } from 'react'
import Link from 'next/link'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { motion, useReducedMotion } from 'motion/react'
import { useListLinkBusy } from '@/components/admin/kit/list-busy'
import { PAGE_CLS, PAGE_SIZE, pageWindow } from './Pagination'

/** Client pager. With `total` it shows numbered pages; without (cursor APIs) just page N + prev/next. */
export default function Pager({ page, onPage, total, pageSize = 20, hasNext }: {
  page: number; onPage: (p: number) => void; total?: number; pageSize?: number; hasNext?: boolean
}) {
  const t = useTranslations('controller.ecom')
  const id = useId()
  const reduce = useReducedMotion()
  const pages = total != null ? Math.ceil(total / pageSize) : null
  const canNext = pages != null ? page < pages : !!hasNext
  if ((pages ?? (hasNext || page > 1 ? 2 : 1)) <= 1) return null
  return (
    <nav className={PAGE_CLS.wrap} aria-label={t('console.pager.label')}>
      <span key={page} className={`${PAGE_CLS.info} animate-fade-in motion-reduce:animate-none`}>
        {total != null
          ? t('console.pager.range', { from: (page - 1) * pageSize + 1, to: Math.min(page * pageSize, total), total: formatNumber(total) })
          : t('console.pager.page', { page })}
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label={t('console.pager.previous')} className={page <= 1 ? PAGE_CLS.disabled : PAGE_CLS.btn}><ChevronLeft className="w-4 h-4" /></button>
        {pages != null && pageWindow(page, pages).map((p, i) =>
          p === '…'
            ? <span key={`e${i}`} className="px-1 text-foreground-muted">…</span>
            : (
              <button key={p} type="button" onClick={() => onPage(p)} aria-current={p === page ? 'page' : undefined} className={`relative ${p === page ? `${PAGE_CLS.base} text-[var(--sel-fg)]` : PAGE_CLS.btn}`}>
                {/* The ink pill slides from the old page to the new one. */}
                {p === page && <motion.span aria-hidden layoutId={`${id}-page`} className="absolute inset-0 bg-[var(--sel-bg)]" style={{ borderRadius: 9999 }} transition={{ duration: reduce ? 0 : 0.35, ease: [0.2, 0.7, 0.2, 1] }} />}
                <span className="relative z-10">{p}</span>
              </button>
            )
        )}
        <button type="button" onClick={() => onPage(page + 1)} disabled={!canNext} aria-label={t('console.pager.next')} className={canNext ? PAGE_CLS.btn : PAGE_CLS.disabled}><ChevronRight className="w-4 h-4" /></button>
      </div>
    </nav>
  )
}


/** Server-paged lists: each page is a ?page=N link (other query params kept); a click dims the list until it lands. */
export function PageLinks({ page, total, pageSize = PAGE_SIZE, base, params = {} }: {
  page: number; total: number; pageSize?: number; base: string; params?: Record<string, string | undefined>
}) {
  const t = useTranslations('controller.ecom')
  const onList = useListLinkBusy()
  const pages = Math.ceil(total / pageSize)
  if (pages <= 1) return null
  const href = (p: number) => {
    const q = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1]))
    if (p > 1) q.set('page', String(p))
    const s = q.toString()
    return s ? `${base}?${s}` : base
  }
  const first = (page - 1) * pageSize + 1
  return (
    <nav className={PAGE_CLS.wrap} aria-label={t('console.pager.label')}>
      <span className={PAGE_CLS.info}>{t('console.pager.range', { from: first, to: Math.min(page * pageSize, total), total: formatNumber(total) })}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        <Link href={href(page - 1)} onClick={onList} aria-label={t('console.pager.previous')} className={page <= 1 ? PAGE_CLS.disabled : PAGE_CLS.btn}><ChevronLeft className="w-4 h-4" /></Link>
        {pageWindow(page, pages).map((p, i) =>
          p === '…'
            ? <span key={`e${i}`} className="px-1 text-foreground-muted">…</span>
            : <Link key={p} href={href(p)} onClick={p === page ? undefined : onList} aria-current={p === page ? 'page' : undefined} className={p === page ? PAGE_CLS.active : PAGE_CLS.btn}>{p}</Link>
        )}
        <Link href={href(page + 1)} onClick={onList} aria-label={t('console.pager.next')} className={page >= pages ? PAGE_CLS.disabled : PAGE_CLS.btn}><ChevronRight className="w-4 h-4" /></Link>
      </div>
    </nav>
  )
}

/** A cursor-paged API ({ items, next_cursor }) as numbered pages; keeps the cursor of each page seen. */
export function useCursorPages<T>(url: string, size = 20) {
  const [page, setPage] = useState(1)
  const [cursors, setCursors] = useState<Array<string | null>>([null])
  const [data, setData] = useState<{ items: T[]; next: string | null } | null>(null)
  const cursor = cursors[page - 1] ?? null
  useEffect(() => {
    let live = true
    setData(null)
    fetch(`${url}${url.includes('?') ? '&' : '?'}limit=${size}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`)
      .then(r => r.json()).then(d => live && setData({ items: d.items ?? [], next: d.next_cursor ?? null }))
      .catch(() => live && setData({ items: [], next: null }))
    return () => { live = false }
  }, [url, size, cursor])
  const go = (p: number) => {
    if (p > page && data?.next) setCursors(cs => [...cs.slice(0, page), data.next])
    setPage(p)
  }
  return { items: data?.items ?? null, page, hasNext: !!data?.next, go }
}
