'use client'

import { useMemo, useState } from 'react'
import { useIsMobile } from '@/hooks/useIsMobile'
import type { SortDir } from '@/components/admin/sortOptions'
import { Table, type Col } from './core'
import { Pager, usePagedRows, EMBEDDED_PAGE_SIZE } from './pager'
import { SortBar } from './list-sort'
import { StackedCard } from './stacked-card'

// The kit Table, except that a wide one on a phone would only scroll sideways, so it becomes a card per row.
// Narrower tables (under 5 columns) stay tables.
const CARDS_FROM = 5

interface Props<T> {
  rows: T[]
  cols: Col<T>[]
  rowKey: (r: T) => string
  empty?: string
  pageSize?: number
  noun?: string
  /** Column used as the card's heading; defaults to the first. */
  titleKey?: string
}

export function CardTable<T>({ titleKey, ...props }: Props<T>) {
  const phone = useIsMobile()
  if (!phone || props.cols.length < CARDS_FROM || !props.rows.length) return <Table {...props} />
  return <Cards {...props} titleKey={titleKey} />
}

function Cards<T>({ rows, cols, rowKey, pageSize = EMBEDDED_PAGE_SIZE, noun, titleKey }: Props<T>) {
  const [sort, setSort] = useState<string | null>(null)
  const [dir, setDir] = useState<SortDir>('desc')
  const sorted = useMemo(() => {
    const c = cols.find(c => c.key === sort)
    if (!c?.sort) return rows
    const s = [...rows].sort((a, b) => {
      const x = c.sort!(a)
      const y = c.sort!(b)
      return x < y ? -1 : x > y ? 1 : 0
    })
    return dir === 'desc' ? s.reverse() : s
  }, [rows, cols, sort, dir])
  const { shown, pager } = usePagedRows(sorted, pageSize, `${sort}|${dir}`)
  const sortCols = cols.filter(c => c.sort && c.label).map(c => ({ key: c.key, label: c.label, type: c.sortType ?? (c.num ? ('number' as const) : ('text' as const)) }))
  return (
    <div className="min-w-0 space-y-2">
      <SortBar
        cols={sortCols}
        sort={sort}
        dir={dir}
        onChange={(key, d) => {
          setSort(key)
          setDir(d ?? 'desc')
        }}
      />
      {shown.map(r => (
        <StackedCard key={rowKey(r)} r={r} cols={cols} titleKey={titleKey} />
      ))}
      <Pager className="px-1" control={pager} noun={noun} />
    </div>
  )
}
