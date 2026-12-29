'use client'

import { useCallback, type ReactNode } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ArrowDown, ArrowUp, ArrowUpDown, Loader2 } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { useIsMobile } from '@/hooks/useIsMobile'
import type { SortDir } from '@/components/admin/sortOptions'
import { useListNav } from './list-busy'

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
  const router = useListNav()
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

/** `busy`: the sort waits for the values it sorts by. */
export function SortArrow({ state, busy }: { state: SortDir | null; busy?: boolean }) {
  const t = useTranslations('admin.kit')
  if (busy)
    return (
      <>
        <Loader2 aria-hidden className="h-3 w-3 animate-spin" />
        <span className="sr-only">{t('listTools.columns.sorting')}</span>
      </>
    )
  if (state === 'asc') return <ArrowUp className="h-3 w-3" />
  if (state === 'desc') return <ArrowDown className="h-3 w-3" />
  return <ArrowUpDown className="h-3 w-3 opacity-30" />
}

/** A card list has no column titles to click: the same sort as a dropdown plus a direction button, below md (`wide`: at
 * every width, for a list without titles). With `count` it is the list's first line: the row count at the start, the sort
 * at the end (infra/docs/MOBILE_UI.md). */
export function SortBar({
  cols,
  sort,
  dir,
  onChange,
  count,
  chips,
  wide,
  busy,
  className = '',
}: {
  cols: SortCol[]
  sort: string | null
  dir: SortDir
  onChange: (key: string | null, dir?: SortDir) => void
  count?: ReactNode
  /** The list's active filters: after the count, the line scrolling sideways. */
  chips?: ReactNode
  wide?: boolean
  /** The chosen sort waits for the values of every row. */
  busy?: boolean
  className?: string
}) {
  const t = useTranslations('admin.kit')
  if (!cols.length && count == null) return null
  const col = cols.find(c => c.key === sort)
  // i18n-keys: admin.kit.list.sortDir.*
  const dirText = col ? t(`list.sortDir.${col.type ?? 'text'}.${dir}`) : ''
  return (
    <div className={`flex min-h-control items-center gap-2 ${wide ? '' : 'md:hidden'} ${className}`}>
      {chips ? (
        // The padding holds the chips' 44 px tap areas inside the scrolling line; the margins keep the line 32 high.
        <div className="-my-2.5 flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-2.5" data-phone-chips="">
          {count != null && <span className="shrink-0 text-sm text-foreground-muted">{count}</span>}
          {chips}
        </div>
      ) : (
        count != null && <p className="min-w-0 flex-1 truncate text-sm text-foreground-muted">{count}</p>
      )}
      {cols.length > 0 && (
        <AdminSelect
          className={chips ? 'ms-auto min-w-0 max-w-[40%] shrink' : count != null ? 'ms-auto min-w-0 max-w-[60%] shrink' : 'min-w-0 flex-1'}
          ariaLabel={t('list.sortBy')}
          value={col?.key ?? ''}
          options={[{ value: '', label: t('list.sortDefault') }, ...cols.map(c => ({ value: c.key, label: t('list.sortNamed', { label: c.label }) }))]}
          onChange={key => onChange(key || null, naturalDir(cols.find(c => c.key === key)?.type))}
        />
      )}
      {col && (
        <button
          type="button"
          aria-label={`${t('list.sortReverse')}: ${dirText}`}
          title={dirText}
          onClick={() => onChange(col.key, dir === 'asc' ? 'desc' : 'asc')}
          className="control-md control-icon shrink-0 border border-border-default text-foreground-secondary hover:bg-surface-secondary"
        >
          <SortArrow state={dir} busy={busy} />
        </button>
      )}
      {col && busy && (
        <span role="status" className="sr-only">
          {t('listTools.columns.sorting')}
        </span>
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
      className={`cursor-pointer select-none whitespace-nowrap hover:text-foreground ${align === 'right' ? 'text-end' : align === 'center' ? 'text-center' : 'text-start'} ${className}`}
      onClick={() => cycle(col.key, col.type)}
    >
      <span className={`inline-flex items-center gap-1 ${align === 'right' ? 'flex-row-reverse' : ''}`}>
        {children ?? col.label}
        <SortArrow state={s} />
      </span>
    </th>
  )
}
