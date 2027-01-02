'use client'

import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Search } from 'lucide-react'
import RowActions, { type RowAction } from '@/components/admin/RowActions'
import { EmptyState, ErrorState, TableSkeleton, type EmptyStateProps } from './states'
import { InfiniteFooter, useReveal, useServerPages, type InfiniteControl, type LoadPage } from './infinite'
import { Pager, usePagedRows, EMBEDDED_PAGE_SIZE, type PagerControl } from './pager'
import { SortArrow, SortBar, useListSort, type SortType } from './list-sort'
import { StackedCard, flushInset, flushToolbarInset } from './stacked-card'
import { ChosenCard, ColumnCard, TickCard, type CardHead } from './column-card'
import { useExportRows } from '@/components/admin/export/export-rows'
import { ListBusy } from './list-busy'
import { LoadingTable } from './skeleton'
import { DataToolbar, type FilterDef } from './data-toolbar'
import { ActionCorner } from './core'
import { OwnColumnLines, isAddedColumn, useAskValues, useKeptOrder, useOwnColumns, type OwnColumnsOptions } from './own-columns'
import { useTakenChips } from './phone-chips'
import { SelectionBar } from './selection-bar'

// List tables. A page's main list scrolls infinitely; a list inside a page (paged / pager) shows ‹ ›
// arrows and a fixed page of rows. Client mode sorts in memory and reveals
// pageSize rows at a time, or shows rows an `infinite` source (useInfiniteList) fetched so far.
// Server mode reads and writes the page's existing query params (?sort&dir, filters, search); the
// server renders the first page and `loadPage` (a server action) appends the next ones without
// touching the URL (see useServerPages). Both modes keep the
// sort in ?sort&dir (see list-sort); column titles are the sort control, and card lists below md get a
// SortBar on the same params. A server page cannot pass `cols` (functions) across the
// client boundary: define the columns in a small client component next to the page.

export { DataToolbar, type DataToolbarProps, type FilterDef, type ToolbarSearch } from './data-toolbar'

export interface DataCol<T> {
  key: string
  label: ReactNode
  render: (r: T) => ReactNode
  /** Client-mode sort value. */
  sort?: (r: T) => number | string
  /** The ?sort value this column writes: required in server mode; client mode defaults to `key`.
   *  With `infinite`, a column with sortParam is sorted by the API, not in memory. */
  sortParam?: string
  /** Labels and first-click direction; defaults to number for `num` columns, else text. */
  sortType?: SortType
  /** The export column this one is, when the keys differ (Export › My columns). */
  exportKey?: string
  num?: boolean
  /** Hide the column below a breakpoint (the mobile card covers small screens anyway). */
  hideBelow?: 'sm' | 'md' | 'lg' | 'xl' | '2xl'
  /** Let long text wrap (and unbroken tokens break) instead of widening the table. */
  wrap?: boolean
  /** A click in this cell is the cell's own (a link with a hover card): it doesn't open the row. */
  ownClick?: boolean
  className?: string
}

export interface BulkAction<T> {
  key: string
  label: string
  icon?: ReactNode
  danger?: boolean
  confirm?: string | ((rows: T[]) => string)
  scope?: string
  /** Offered only for ticked rows it fits. */
  when?: (rows: T[]) => boolean
  /** False keeps the ticks (nothing was done). */
  onRun: (rows: T[]) => void | boolean | Promise<void | boolean>
}

export interface DataTableProps<T> {
  rows: T[]
  cols: DataCol<T>[]
  rowKey: (r: T) => string
  mode?: 'client' | 'server'
  /** Server mode: total matching rows, current page, rows per page. */
  total?: number
  page?: number
  pageSize?: number
  /** Server mode: page link builder; defaults to the current URL with ?page set. */
  pageHref?: (page: number) => string
  /** Server mode: server action returning the rows of a later page, appended on scroll. */
  loadPage?: LoadPage<T>
  /** Client mode fed page by page from an API (useInfiniteList): rows are everything loaded so far. */
  infinite?: InfiniteControl & { loading?: boolean }
  /** A list inside a page (more content below it): rows in memory, shown a page at a time with ‹ › arrows. */
  paged?: boolean
  /** A list inside a page fed one page at a time from an API (usePagedList): rows are that page. */
  pager?: PagerControl
  /** Rows removed locally (deleted) that earlier accumulated pages may still hold. */
  hide?: (r: T) => boolean
  /** Footer wording: "Showing X of Y <noun>". */
  noun?: string
  /** Search box. Server mode writes ?param; client mode filters rows by `match`. A picked suggestion opens its own page,
   *  or with `stay` this list searches for it. */
  search?: { placeholder: string; param?: string; suggestType?: string; stay?: boolean; match?: (r: T) => string }
  filters?: FilterDef[]
  /** Extra controls at the right end of the toolbar. */
  toolbar?: ReactNode
  selectable?: boolean
  /** The list holds the ticks itself (its own bar, ticks on its phone cards); without it the table does. With `all` every
   *  row has one, also those loaded later. */
  selection?: { selected: Set<string>; all?: boolean; onChange: (next: Set<string>) => void }
  /** The select-all box's words where the page names its rows ("Select all loaded orders"). */
  selectAllLabel?: string
  bulkActions?: BulkAction<T>[]
  rowActions?: (r: T) => RowAction[]
  /** More in the actions cell, after the row's actions (a button of its own, a second group). */
  rowAside?: (r: T) => ReactNode
  onRowClick?: (r: T) => void
  /** What opens under a row, across the table (its options); nothing for a closed row. */
  detail?: (r: T) => ReactNode
  /** Card per row below md. */
  mobileCard?: (r: T) => ReactNode
  /** Without a `mobileCard`: build the card from the columns (first column heads it). */
  autoCards?: boolean
  tickCards?: boolean // tick boxes beside a `mobileCard` too, when selectable
  /** Replace the mobile rendering entirely (an existing MobileList). A function gets the loaded rows, and `tick`, which
   *  puts a row's tick box beside its card. */
  mobile?: ReactNode | ((rows: T[], tick: (r: T, card: ReactNode) => ReactNode) => ReactNode)
  loading?: boolean
  error?: string | null
  empty?: string | EmptyStateProps
  /** Inside a card that already has a border. */
  bare?: boolean
  /** The table shows from this width up, cards below it (default md; a wide table takes lg). */
  wideFrom?: 'lg'
  /** Client mode: namespaces ?sort when several tables share a page. */
  sortNs?: string
  /** Offers this table's visible and selected rows (rowKey = record id) to that key's Export dialog. */
  exportKey?: string
  /** The person's own columns on this list (order, hidden, extra ones; the Columns icon of its filter row). */
  ownColumns?: OwnColumnsOptions<T>
  /** Once the person chose the columns, the phone cards are built from them, starting with these (keys of `cols`). */
  cardHead?: CardHead
  /** The guided tour's mark on the table (data-tour; the computer layout only). */
  tour?: string
  /** Loading shows the real column headings over the rows (LoadingTable), as on a page that had them. */
  loadingHeads?: boolean
  /** A visible heading over the row actions, as on a page that showed one; otherwise it is only read out. */
  actionsLabel?: string
}

const HIDE = { sm: 'hidden sm:table-cell', md: 'hidden md:table-cell', lg: 'hidden lg:table-cell', xl: 'hidden xl:table-cell', '2xl': 'hidden 2xl:table-cell' }

interface DataRowProps<T> {
  r: T
  k: string
  cols: DataCol<T>[]
  selectable?: boolean
  isSelected: boolean
  onToggle: (k: string) => void
  onRowClick?: (r: T) => void
  rowActions?: (r: T) => RowAction[]
  rowAside?: (r: T) => ReactNode
}

// Memoized: appending a page renders only the new rows (cols and handlers keep their identity until
// the parent itself re-renders).
const DataRow = memo(function DataRow<T>({ r, k, cols, selectable, isSelected, onToggle, onRowClick, rowActions, rowAside }: DataRowProps<T>) {
  const t = useTranslations('admin.kit')
  return (
    <tr onClick={onRowClick ? () => onRowClick(r) : undefined} className={`border-b border-border-default/60 last:border-0 ${onRowClick ? 'cursor-pointer hover:bg-surface-secondary/60' : ''}`}>
      {selectable && (
        <td className="px-3 py-2.5" onClick={e => e.stopPropagation()}>
          <input type="checkbox" aria-label={t('table.selectRow')} checked={isSelected} onChange={() => onToggle(k)} />
        </td>
      )}
      {cols.map(c => (
        <td key={c.key} onClick={c.ownClick ? e => e.stopPropagation() : undefined} className={`${c.wrap ? 'min-w-[8rem] whitespace-normal [overflow-wrap:anywhere]' : 'whitespace-nowrap'} px-3 py-2.5 align-middle ${c.num ? 'text-end tabular-nums' : ''} ${c.hideBelow ? HIDE[c.hideBelow] : ''} ${c.className ?? ''}`}>
          {c.render(r)}
        </td>
      ))}
      {(rowActions || rowAside) && (
        <td className="px-3 py-2.5 text-end" onClick={e => e.stopPropagation()}>
          {rowAside ? (
            <div className="flex items-center justify-end gap-1">
              {rowActions && <RowActions actions={rowActions(r)} size="sm" />}
              {rowAside(r)}
            </div>
          ) : (
            rowActions && <RowActions actions={rowActions(r)} size="sm" />
          )}
        </td>
      )}
    </tr>
  )
}) as <T>(p: DataRowProps<T>) => ReactNode

// After hydration only the layout that is showing renders (the server sends both, one hidden by CSS):
// a long list otherwise keeps a second, invisible copy of every row and re-renders it on each append.
function useWide(from = 768): boolean | null {
  const [wide, setWide] = useState<boolean | null>(null)
  useEffect(() => {
    const mq = window.matchMedia(`(min-width: ${from}px)`)
    const on = () => setWide(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [from])
  return wide
}

const MobileCardRow = memo(function MobileCardRow<T>({ r, render }: { r: T; render: (r: T) => ReactNode }) {
  return <>{render(r)}</> // No box around it: in a card the last one has no line under it (globals.css).
}) as <T>(p: { r: T; render: (r: T) => ReactNode }) => ReactNode

export function DataTable<T>(props: DataTableProps<T>) {
  const { rows, cols: baseCols, rowKey, mode = 'client', pageSize = props.paged ? EMBEDDED_PAGE_SIZE : 25, search, filters, toolbar, selectable, bulkActions, rowActions, rowAside, onRowClick, mobile, empty, bare, infinite, pager, noun, hide, sortNs, autoCards } = props
  const actionsCol = !!(rowActions || rowAside)
  const t = useTranslations('admin.kit')
  const tc = useTranslations('common')
  // An infinite list sorts through its API, like a server one.
  const ownCols = useOwnColumns(props.ownColumns, baseCols, rowKey, mode === 'server' || !!infinite)
  const cols = ownCols.cols
  const chosen = ownCols.chosen
  const cardHead = props.cardHead
  const autoCard = useCallback(
    (r: T) =>
      chosen ? (
        <ChosenCard r={r} cols={cols} all={baseCols} head={cardHead} onClick={onRowClick ? () => onRowClick(r) : undefined} footer={rowActions && <RowActions actions={rowActions(r)} size="sm" />} />
      ) : (
        <StackedCard r={r} cols={cols} onClick={onRowClick ? () => onRowClick(r) : undefined} footer={rowActions && <RowActions actions={rowActions(r)} size="sm" />} />
      ),
    [chosen, cols, baseCols, cardHead, onRowClick, rowActions]
  )
  const mobileCard = props.mobileCard ?? (autoCards ? autoCard : undefined)
  const server = mode === 'server'
  const lg = props.wideFrom === 'lg'
  const wide = useWide(lg ? 1024 : 768)
  const listSort = useListSort(server ? undefined : sortNs)
  const sortKey = listSort.sort
  const desc = listSort.dir === 'desc'
  const [q, setQ] = useState('')
  const [own, setOwn] = useState<Set<string>>(new Set())
  const held = useRef(props.selection)
  const setSelected = useCallback((next: (prev: Set<string>) => Set<string>) => {
    if (held.current) held.current.onChange(next(held.current.selected))
    else setOwn(next)
  }, [])

  const sortCol = sortKey ? cols.find(c => (c.sortParam ?? c.key) === sortKey) : undefined
  // Sorted here by an added column: first the values of every row (200 a request); until then the order stays.
  const allValues = !!sortCol?.sort && isAddedColumn(sortCol.key)
  const waiting = allValues && !ownCols.ready(rows)
  const sortedRows = useMemo(() => {
    if (server) return rows
    let r = rows
    if (search?.match && q.trim()) {
      const needle = q.trim().toLowerCase()
      r = r.filter(x => search.match!(x).toLowerCase().includes(needle))
    }
    if (sortCol?.sort && !(infinite && sortCol.sortParam) && !waiting) {
      r = [...r].sort((a, b) => {
        const x = sortCol.sort!(a)
        const y = sortCol.sort!(b)
        return x < y ? -1 : x > y ? 1 : 0
      })
      if (desc) r.reverse()
    }
    return r
  }, [server, rows, sortCol, desc, q, search, infinite, waiting])
  const shownRows = useKeptOrder(sortedRows, waiting, ownCols.idOf)

  const sv = useServerPages({ rows: server ? rows : [], page: server ? (props.page ?? 1) : 1, total: server ? (props.total ?? rows.length) : 0, rowKey, pageHref: props.pageHref, loadPage: props.loadPage, pageSize: props.pageSize })
  const reveal = useReveal(shownRows, pageSize, `${q}|${sortKey}|${desc}`)
  const paging = usePagedRows(shownRows, pageSize, `${q}|${sortKey}|${desc}`)
  const pagerCtl = pager ?? (props.paged && !server ? paging.pager : null)
  const visibleAll = server ? sv.rows : infinite || pager ? shownRows : props.paged ? paging.shown : reveal.shown
  const visible = hide ? visibleAll.filter(r => !hide(r)) : visibleAll
  // The person's columns build the page's own phone cards too (MobileListCard and OwnCardBody read this by row id).
  const idOf = ownCols.idOf
  const card = useMemo(() => {
    if (!chosen) return null
    const byId = new Map(visible.map(r => [idOf.current(r), r] as const))
    return function rowCard(id: string) {
      const r = byId.get(id)
      return r === undefined ? null : <ColumnCard r={r} cols={cols} all={baseCols} head={cardHead} />
    }
  }, [chosen, visible, idOf, cols, baseCols, cardHead])
  const control: InfiniteControl = server ? sv.control : infinite ? { ...infinite, total: q.trim() ? null : infinite.total } : reveal.control
  const loading = props.loading || !!infinite?.loading
  const firstPageError = infinite && !rows.length ? infinite.error : null
  const error = props.error ?? firstPageError
  // The phone list's sort line also carries the list's filter chips (phone-chips), only while it shows: an empty or failed
  // list leaves them in the filter bar.
  const phoneList = !!(mobile || mobileCard) && wide !== true && !loading && !error && visible.length > 0
  const chips = useTakenChips(props.ownColumns?.list ?? props.exportKey, phoneList)
  const loadedRows = server ? sv.rows : rows

  const sortParamOf = (c: DataCol<T>) => (server ? c.sortParam : (c.sortParam ?? (c.sort ? c.key : undefined)))
  const sortTypeOf = (c: DataCol<T>): SortType => c.sortType ?? (c.num ? 'number' : 'text')
  const onHeader = (c: DataCol<T>) => {
    const key = sortParamOf(c)
    if (key) listSort.cycle(key, sortTypeOf(c))
  }
  const sortState = (c: DataCol<T>) => {
    const key = sortParamOf(c)
    return key ? listSort.stateOf(key) : null
  }
  const sortCols = cols.flatMap(c => {
    const key = sortParamOf(c)
    return key ? [{ key, label: typeof c.label === 'string' && c.label ? c.label : c.key, type: sortTypeOf(c) }] : []
  })

  const toggleRow = useCallback(
    (k: string) =>
      setSelected(prev => {
        const n = new Set(prev)
        if (n.has(k)) n.delete(k)
        else n.add(k)
        return n
      }),
    [setSelected]
  )
  const keys = visible.map(rowKey)
  // The extra columns' values of the rows on screen (all rows for a sort by one), asked again on new rows.
  useAskValues(ownCols.lines ? ownCols.need : null, allValues ? rows : visible)
  const selected = props.selection?.all ? new Set(keys) : (props.selection?.selected ?? own)
  held.current = props.selection && { ...props.selection, selected }
  const allOn = keys.length > 0 && keys.every(k => selected.has(k))
  const selectedRows = loadedRows.filter(r => selected.has(rowKey(r)))
  // The table's own ticks keep to the rows it has: a new filter or search drops the others.
  const ownTicks = !props.selection
  useEffect(() => {
    if (ownTicks && !loading)
      setOwn(prev => {
        if (!prev.size) return prev
        const live = new Set(loadedRows.map(rowKey))
        const keep = [...prev].filter(k => live.has(k))
        return keep.length === prev.size ? prev : new Set(keep)
      })
  }, [ownTicks, loading, loadedRows, rowKey])
  // With `all` ticked an export takes every row that matches, not only the loaded ones.
  useExportRows(props.exportKey, keys, selectable && !props.selection?.all ? [...selected] : undefined)
  const emptyProps: EmptyStateProps = typeof empty === 'string' ? { title: empty } : (empty ?? { title: t('table.empty') })

  // The phone list's first line: how many rows, then the sort.
  const rowCount = server ? (props.total ?? sv.rows.length) : infinite ? (q.trim() ? visible.length : (infinite.total ?? visible.length)) : (pager?.total ?? shownRows.length)
  const countLine = t.rich('phone.count', { count: rowCount, noun: noun ?? t('infinite.rows'), n: c => <span className="font-medium tabular-nums text-foreground">{c}</span> })

  const hasToolbar = !!(search || filters?.length || toolbar)
  const toolbarNode = hasToolbar ? (
    server ? (
      <DataToolbar search={search} filters={filters}>
        {toolbar}
      </DataToolbar>
    ) : (
      <div className={`flex flex-wrap items-center gap-2 ${bare ? flushToolbarInset : ''}`}>
        {search && (
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
            <input
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder={search.placeholder}
              aria-label={tc('actions.search')}
              className="field-md w-full border border-border-default bg-surface-elevated ps-9 text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500/40"
            />
          </div>
        )}
        {toolbar && <ActionCorner className="ms-auto flex flex-wrap items-center gap-2 max-md:flex-nowrap max-md:gap-1.5">{toolbar}</ActionCorner>}
      </div>
    )
  ) : null

  // Rows on screen while a list navigation or the pager's next page loads: dimmed, never replaced.
  const busy = loading || !!pagerCtl?.loading
  let body: ReactNode
  const heads = (c: DataCol<T>) => (typeof c.label === 'string' ? c.label : '')
  if (loading)
    body = props.loadingHeads ? (
      <LoadingTable bare={bare} columns={[...(selectable ? [''] : []), ...cols.map(heads), ...(actionsCol ? [props.actionsLabel ?? ''] : [])]} numeric={cols.filter(c => c.num).map(heads)} />
    ) : (
      <TableSkeleton cols={Math.min(cols.length, 6)} />
    )
  else if (error)
    body = (
      <ErrorState
        body={error}
        bare={bare}
        actionNode={
          firstPageError && !props.error ? (
            <button type="button" onClick={infinite?.retry ?? infinite?.loadMore} className="control-sm border border-border-default text-foreground hover:bg-surface-secondary">
              {t('table.retry')}
            </button>
          ) : undefined
        }
      />
    )
  else if (!visible.length) body = <EmptyState {...emptyProps} bare={bare} />
  else
    body = (
      <>
        {(mobile || mobileCard) && wide !== true && (
          <div className={`space-y-3 ${lg ? 'lg:hidden' : 'md:hidden'} ${bare && mobileCard && !mobile ? `${flushInset} max-md:[[data-card]_&>[data-list-card]]:!mt-0` : ''}`}>
            <SortBar cols={sortCols} sort={sortKey} dir={listSort.dir} onChange={listSort.set} count={countLine} chips={chips} busy={waiting} />
            <OwnColumnLines lines={ownCols.lines} card={card}>
              {typeof mobile === 'function'
                ? mobile(visible, (r, c) => (selectable ? <TickCard key={rowKey(r)} on={selected.has(rowKey(r))} onToggle={() => toggleRow(rowKey(r))}>{c}</TickCard> : c))
                : (mobile ??
                  visible.map(r => {
                    const k = rowKey(r)
                    return selectable && (mobileCard === autoCard || props.tickCards) ? (
                      <TickCard key={k} on={selected.has(k)} onToggle={() => toggleRow(k)}>
                        <MobileCardRow r={r} render={mobileCard!} />
                      </TickCard>
                    ) : (
                      <MobileCardRow key={k} r={r} render={mobileCard!} />
                    )
                  }))}
            </OwnColumnLines>
          </div>
        )}
        {(!(mobile || mobileCard) || wide !== false) && (
        <div data-card={bare ? undefined : ''} data-tour={props.tour} className={`${mobile || mobileCard ? (lg ? 'hidden lg:block' : 'hidden md:block') : ''} ${bare ? '' : 'rounded-xl border border-border-default bg-surface-elevated'} overflow-hidden`}>
          {/* relative: the header's sr-only labels are absolute, and only a positioned scroller clips them. */}
          <div className="relative overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border-default bg-surface-secondary/50 text-xs text-foreground-muted">
                  {selectable && (
                    <th className="w-10 px-3 py-2.5">
                      <input
                        type="checkbox"
                        aria-label={props.selectAllLabel ?? t('table.selectAll')}
                        title={props.selectAllLabel ?? t('table.selectAll')}
                        checked={allOn}
                        onChange={() => setSelected(prev => (allOn ? new Set([...prev].filter(k => !keys.includes(k))) : new Set([...prev, ...keys])))}
                      />
                    </th>
                  )}
                  {cols.map(c => {
                    const s = sortState(c)
                    const sortable = !!sortParamOf(c)
                    const busy = waiting && c === sortCol
                    return (
                      <th
                        key={c.key}
                        aria-sort={s === 'asc' ? 'ascending' : s === 'desc' ? 'descending' : undefined}
                        aria-busy={busy || undefined}
                        className={`whitespace-nowrap px-3 py-2.5 font-medium ${c.num ? 'text-end' : 'text-start'} ${c.hideBelow ? HIDE[c.hideBelow] : ''} ${sortable ? 'cursor-pointer select-none hover:text-foreground' : ''}`}
                        onClick={() => sortable && onHeader(c)}
                      >
                        <span className={`inline-flex items-center gap-1 ${c.num ? 'flex-row-reverse' : ''}`}>
                          {c.label}
                          {sortable && <SortArrow state={s} busy={busy} />}
                        </span>
                      </th>
                    )
                  })}
                  {actionsCol && (
                    <th className="px-3 py-2.5 text-end font-medium">
                      {props.actionsLabel ?? <span className="sr-only">{t('table.actions')}</span>}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {visible.map(r => {
                  const k = rowKey(r)
                  const row = <DataRow key={k} r={r} k={k} cols={cols} selectable={selectable} isSelected={selected.has(k)} onToggle={toggleRow} onRowClick={onRowClick} rowActions={rowActions} rowAside={rowAside} />
                  if (!props.detail) return row
                  const more = props.detail(r)
                  return (
                    <Fragment key={k}>
                      {row}
                      {more && (
                        <tr className="border-b border-border-default/60 last:border-0">
                          <td colSpan={cols.length + (selectable ? 1 : 0) + (actionsCol ? 1 : 0)} className="px-3 pb-3 pt-0">
                            {more}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
        )}
      </>
    )

  const bar = selectable && bulkActions && selectedRows.length > 0 && (
    <SelectionBar actions={bulkActions} rows={selectedRows} total={loadedRows.length} clear={() => setSelected(() => new Set())} below={wide === false} />
  )
  return (
    <div className="min-w-0 space-y-3">
      {toolbarNode}
      {wide !== false && bar}
      <ListBusy busy={busy} dim={!loading}>
        {body}
      </ListBusy>
      {wide === false && bar}
      {pagerCtl ? (
        !loading && !props.error && (bare ? <Pager className={`px-3 pb-3 ${flushInset}`} control={pagerCtl} noun={noun} /> : <Pager dock control={pagerCtl} noun={noun} />)
      ) : (
        !loading && !props.error && !firstPageError && (visible.length > 0 || control.hasMore || control.error) && <InfiniteFooter shown={visible.length} control={control} noun={noun} />
      )}
    </div>
  )
}
