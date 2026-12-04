'use client'

import { useCallback, type ReactNode } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { useIsMobile } from '@/hooks/useIsMobile'
import type { SortDir } from '@/components/admin/sortOptions'

// The one list sort: ?sort=<key>&dir=asc|desc, written by clicking column titles (phone card lists: SortBar).
// A header goes natural direction → flipped → cleared (back to the list's default order).

export type SortType = 'text' | 'number' | 'date'

export interface SortCol {
  key: string
  label: string
  type?: SortType
}

export const naturalDir = (type: SortType = 'text'): SortDir => (type === 'text' ? 'asc' : 'desc')

export interface ListSortState {
  sort: string | null
  dir: SortDir
  set: (key: string | null, dir?: SortDir) => void
  /** Header click: natural → flipped → cleared. */
  cycle: (key: string, type?: SortType) => void
  stateOf: (key: string) => SortDir | null
}

/** `ns` namespaces the params (`<ns>.sort`) when several client-sorted tables share a page. */
export function useListSort(ns?: string): ListSortState {
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const sortP = ns ? `${ns}.sort` : 'sort'
  const dirP = ns ? `${ns}.dir` : 'dir'
  const sort = sp.get(sortP)
  const dir: SortDir = sp.get(dirP) === 'asc' ? 'asc' : 'desc'

  const set = useCallback(
    (key: string | null, d?: SortDir) => {
      const q = new URLSearchParams(sp.toString())
      if (key) {
        q.set(sortP, key)
        q.set(dirP, d ?? 'desc')
      } else {
        q.delete(sortP)
        q.delete(dirP)
      }
      if (!ns) q.delete('page')
      const qs = q.toString()
      router.push(`${pathname}${qs ? `?${qs}` : ''}`, { scroll: false })
    },
    [sp, router, pathname, sortP, dirP, ns]
  )

  const cycle = useCallback(
    (key: string, type?: SortType) => {
      const natural = naturalDir(type)
      if (sort !== key) set(key, natural)
      else if (dir === natural) set(key, natural === 'asc' ? 'desc' : 'asc')
      else set(null)
    },
    [sort, dir, set]
  )

  const stateOf = useCallback((key: string) => (sort === key ? dir : null), [sort, dir])
  return { sort, dir, set, cycle, stateOf }
}

export function SortArrow({ state }: { state: SortDir | null }) {
  if (state === 'asc') return <ArrowUp className="h-3 w-3" />
  if (state === 'desc') return <ArrowDown className="h-3 w-3" />
  return <ArrowUpDown className="h-3 w-3 opacity-30" />
}

const DIR_LABEL: Record<SortType, Record<SortDir, string>> = {
  text: { asc: 'Ascending', desc: 'Descending' },
  number: { asc: 'Low to high', desc: 'High to low' },
  date: { asc: 'Oldest first', desc: 'Newest first' },
}

/** A card list has no column titles to click: the same sort as a dropdown plus a direction button, below md. */
export function SortBar({
  cols,
  sort,
  dir,
  onChange,
  className = '',
}: {
  cols: SortCol[]
  sort: string | null
  dir: SortDir
  onChange: (key: string | null, dir?: SortDir) => void
  className?: string
}) {
  if (!cols.length) return null
  const col = cols.find(c => c.key === sort)
  return (
    <div className={`flex items-center gap-2 md:hidden ${className}`}>
      <AdminSelect
        className="min-w-0 flex-1"
        ariaLabel="Sort by"
        value={col?.key ?? ''}
        options={[{ value: '', label: 'Sort: default' }, ...cols.map(c => ({ value: c.key, label: `Sort: ${c.label}` }))]}
        onChange={key => onChange(key || null, naturalDir(cols.find(c => c.key === key)?.type))}
      />
      {col && (
        <button
          type="button"
          title="Reverse the order"
          onClick={() => onChange(col.key, dir === 'asc' ? 'desc' : 'asc')}
          className="control-md hit-44 relative shrink-0 whitespace-nowrap border border-border-default text-foreground-secondary hover:bg-surface-secondary"
        >
          <SortArrow state={dir} />
          {DIR_LABEL[col.type ?? 'text'][dir]}
        </button>
      )}
    </div>
  )
}

/** SortBar on ?sort&dir, for hand-rolled card lists whose desktop table uses SortTh. Phones only. */
export function MobileSort({ cols, ns, className }: { cols: SortCol[]; ns?: string; className?: string }) {
  const phone = useIsMobile()
  const { sort, dir, set } = useListSort(ns)
  if (!phone) return null
  return <SortBar cols={cols} sort={sort} dir={dir} onChange={set} className={className} />
}

/** A sortable header cell for hand-rolled tables; same behaviour as DataTable's headers. */
export function SortTh({
  col,
  className = '',
  align = 'left',
  children,
  ns,
}: {
  col: SortCol
  className?: string
  align?: 'left' | 'right' | 'center'
  children?: ReactNode
  ns?: string
}) {
  const { stateOf, cycle } = useListSort(ns)
  const s = stateOf(col.key)
  return (
    <th
      aria-sort={s === 'asc' ? 'ascending' : s === 'desc' ? 'descending' : undefined}
      className={`cursor-pointer select-none whitespace-nowrap hover:text-foreground ${align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left'} ${className}`}
      onClick={() => cycle(col.key, col.type)}
    >
      <span className={`inline-flex items-center gap-1 ${align === 'right' ? 'flex-row-reverse' : ''}`}>
        {children ?? col.label}
        <SortArrow state={s} />
      </span>
    </th>
  )
}
