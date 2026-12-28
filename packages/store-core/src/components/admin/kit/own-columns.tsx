'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { arrangeColumns, MAX_COLUMN_IDS, type ArrangedColumn, type ListColumnMeta } from '@jeffi/list-filters/client'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import type { DataCol } from './data-table'
import type { SortType } from './list-sort'

// Own columns (admin_list_columns): each person's columns per list, handed over by the admin layout;
// the extra columns a list offers; the standard columns its table publishes for the menu; the values
// of the rows on screen. Outside the provider (business portal, controller) every table keeps its own.

export interface StandardColumn {
  key: string
  label: string
  exportKey?: string
}

export interface OwnColumnsInitial {
  choices: Record<string, string[]>
  meta: Record<string, ListColumnMeta[]>
}

interface OwnColumnsState {
  choices: Record<string, string[]>
  setChoice: (list: string, columns: string[] | null) => void
  meta: Record<string, ListColumnMeta[] | undefined>
  /** What the list offers and the stored choice (undefined when the request failed); `fresh` skips the cache. */
  loadMeta: (list: string, fresh?: boolean) => Promise<ListLoad>
  standard: Record<string, StandardColumn[] | undefined>
  publish: (list: string, cols: StandardColumn[] | null) => void
}

interface ListLoad {
  extra: ListColumnMeta[]
  columns?: string[] | null
}

const Ctx = createContext<OwnColumnsState | null>(null)
/** What a phone card of a table with own columns reads by its row id: the extra columns' lines, and once the person
 *  chose the columns the whole card body (ColumnCard). */
interface CardParts {
  lines: ((id: string) => ReactNode) | null
  card: ((id: string) => ReactNode) | null
}

const LinesCtx = createContext<CardParts | null>(null)

const ENTRY_KEY = /^[a-z][a-z0-9_]{0,47}$/
const NUMERIC = new Set(['money', 'number', 'percent'])

export function ListColumnsProvider({ initial, children }: { initial?: OwnColumnsInitial; children: ReactNode }) {
  const [choices, setChoices] = useState<Record<string, string[]>>(initial?.choices ?? {})
  const [meta, setMeta] = useState<Record<string, ListColumnMeta[] | undefined>>(initial?.meta ?? {})
  const [standard, setStandard] = useState<Record<string, StandardColumn[] | undefined>>({})
  const loads = useRef(new Map<string, Promise<ListLoad>>())
  // Bumped by every change of a list's choice: a load that started before one doesn't undo it.
  const stamps = useRef(new Map<string, number>())

  const setChoice = useCallback((list: string, columns: string[] | null) => {
    stamps.current.set(list, (stamps.current.get(list) ?? 0) + 1)
    setChoices(prev => {
      const next = { ...prev }
      if (columns?.length) next[list] = columns
      else delete next[list]
      return next
    })
  }, [])

  // Also brings the stored choice up to date: one changed on another device shows when the menu opens.
  const loadMeta = useCallback(
    (list: string, fresh = false) => {
      const known = fresh ? undefined : loads.current.get(list)
      if (known) return known
      const at = stamps.current.get(list) ?? 0
      const p = fetch(`/api/admin/list-columns?list=${encodeURIComponent(list)}`, { cache: 'no-store' })
        .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((j: { columns?: string[] | null; extra?: ListColumnMeta[] }): ListLoad => {
          const extra = Array.isArray(j.extra) ? j.extra : []
          setMeta(prev => ({ ...prev, [list]: extra }))
          if (j.columns === undefined || (stamps.current.get(list) ?? 0) !== at) return { extra }
          setChoice(list, j.columns)
          return { extra, columns: j.columns }
        })
        .catch((): ListLoad => {
          loads.current.delete(list)
          return { extra: [] }
        })
      loads.current.set(list, p)
      return p
    },
    [setChoice]
  )

  const publish = useCallback((list: string, cols: StandardColumn[] | null) => {
    setStandard(prev => {
      const was = prev[list]
      if (cols && was && was.length === cols.length && was.every((c, i) => c.key === cols[i].key && c.label === cols[i].label && c.exportKey === cols[i].exportKey)) return prev
      if (!cols && !was) return prev
      const next = { ...prev }
      if (cols) next[list] = cols
      else delete next[list]
      return next
    })
  }, [])

  const value = useMemo(() => ({ choices, setChoice, meta, loadMeta, standard, publish }), [choices, setChoice, meta, loadMeta, standard, publish])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useListColumnsState = () => useContext(Ctx)

/** A column the menu can't offer: no title to choose it by, or a key a choice can't hold. */
export const isFixedColumn = (c: { key: string; label: unknown }) => typeof c.label !== 'string' || !c.label.trim() || !ENTRY_KEY.test(c.key)

/** The heading of an extra column in the reader's language. */
export function useColumnLabel() {
  const t = useTranslations('admin.kit')
  return useCallback(
    (m: Pick<ListColumnMeta, 'key' | 'label'>) => {
      const k = `listTools.columns.label.${m.label}`
      return t.has(k) ? t(k) : m.label.replace(/_/g, ' ').replace(/^./, s => s.toUpperCase())
    },
    [t]
  )
}

/** An extra column's value as text, in the store's formats. */
export function useColumnValue() {
  const fmt = useStoreFormatters()
  const t = useTranslations('admin.kit')
  return useCallback(
    (m: ListColumnMeta, v: unknown): string => {
      if (v === null || v === undefined || v === '') return '—'
      const n = Number(v)
      switch (m.format) {
        case 'money':
          return Number.isFinite(n) ? fmt.money(n) : String(v)
        case 'number':
          return Number.isFinite(n) ? fmt.number(n) : String(v)
        case 'percent':
          return Number.isFinite(n) ? fmt.percent(n / 100, 1) : String(v)
        case 'date':
          return fmt.date(String(v))
        case 'datetime':
          return fmt.dateTime(String(v))
        case 'word': {
          const s = String(v)
          if (typeof m.words === 'string') return t.has(`${m.words}.${s}`) ? t(`${m.words}.${s}`) : s
          return m.words?.[s] ?? s
        }
        default:
          return String(v)
      }
    },
    [fmt, t]
  )
}

const sortTypeOf = (m: ListColumnMeta): SortType => (m.format === 'date' || m.format === 'datetime' ? 'date' : NUMERIC.has(m.format) ? 'number' : 'text')

function sortValue(m: ListColumnMeta, v: unknown): number | string {
  if (v === null || v === undefined) return ''
  if (NUMERIC.has(m.format)) return Number(v) || 0
  if (m.format === 'date' || m.format === 'datetime') return Date.parse(String(v)) || 0
  return String(v).toLowerCase()
}

export interface OwnColumnsOptions<T> {
  /** The list's registry key (the filter entity). */
  list: string
  /** Extra columns sort through ?sort on the server (the list's loader reads its entity's column sorts). */
  sorts?: boolean
  /** The row's id as the entity knows it, when rowKey differs. */
  id?: (r: T) => string
}

type Values = Record<string, Record<string, unknown> | null>

/** The table's columns as the person chose them, plus what a phone card shows of the extra ones. */
export function useOwnColumns<T>(own: OwnColumnsOptions<T> | undefined, cols: DataCol<T>[], rowKey: (r: T) => string, server: boolean) {
  const st = useListColumnsState()
  const list = st && own ? own.list : null
  const label = useColumnLabel()
  const show = useColumnValue()
  // Read through a ref: an inline rowKey would otherwise make every column new on each render.
  const idRef = useRef(own?.id ?? rowKey)
  idRef.current = own?.id ?? rowKey

  const offered = useMemo(
    () => cols.filter(c => !isFixedColumn(c)).map((c): StandardColumn => ({ key: c.key, label: c.label as string, ...(c.exportKey ? { exportKey: c.exportKey } : {}) })),
    [cols]
  )
  const sig = offered.map(c => `${c.key}\u0001${c.label}\u0001${c.exportKey ?? ''}`).join('\u0002')
  const publish = st?.publish
  useEffect(() => {
    if (!list || !publish) return
    publish(list, offered)
    return () => publish(list, null)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sig stands for `offered`
  }, [list, publish, sig])

  const choice = list ? st?.choices[list] : undefined
  const meta = list ? st?.meta[list] : undefined
  const wantsExtra = !!choice?.some(e => e.startsWith('+'))
  const loadMeta = st?.loadMeta
  useEffect(() => {
    if (list && wantsExtra && !meta && loadMeta) void loadMeta(list)
  }, [list, wantsExtra, meta, loadMeta])

  const arranged: ArrangedColumn[] | null = useMemo(() => {
    if (!choice?.length) return null
    const fixed = new Set(cols.filter(isFixedColumn).map(c => c.key))
    // Extras show once the list says what they are.
    return arrangeColumns(
      cols.map(c => c.key),
      choice,
      fixed,
      new Set((meta ?? []).map(m => m.key))
    )
  }, [choice, cols, meta])
  const extras = useMemo(() => (arranged && meta ? arranged.filter(c => c.extra).map(c => meta.find(m => m.key === c.key)!).filter(Boolean) : []), [arranged, meta])
  const extraSig = extras.map(m => m.key).join(',')

  const [values, setValues] = useState<{ sig: string; map: Values; failed: boolean }>({ sig: '', map: {}, failed: false })
  const asked = useRef<{ sig: string; ids: Set<string> }>({ sig: '', ids: new Set() })
  const need = useCallback(
    (ids: string[]) => {
      if (!list || !extraSig) return
      if (asked.current.sig !== extraSig) asked.current = { sig: extraSig, ids: new Set() }
      const fresh = [...new Set(ids)].filter(id => !asked.current.ids.has(id))
      if (!fresh.length) return
      fresh.forEach(id => asked.current.ids.add(id))
      const keys = extraSig.split(',')
      for (let i = 0; i < fresh.length; i += MAX_COLUMN_IDS) {
        const batch = fresh.slice(i, i + MAX_COLUMN_IDS)
        fetch('/api/admin/list-columns/values', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ list, keys, ids: batch }) })
          .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
          .then((j: { values?: Values }) => {
            const got = j.values ?? {}
            setValues(prev => {
              const map = prev.sig === extraSig ? { ...prev.map } : {}
              for (const id of batch) map[id] = got[id] ?? null
              return { sig: extraSig, map, failed: prev.sig === extraSig && prev.failed }
            })
          })
          .catch(() => setValues(prev => ({ sig: extraSig, map: prev.sig === extraSig ? prev.map : {}, failed: true })))
      }
    },
    [list, extraSig]
  )

  const map = values.sig === extraSig ? values.map : {}
  const failed = values.sig === extraSig && values.failed
  const cell = useCallback(
    (m: ListColumnMeta, r: T): string => {
      const id = idRef.current(r)
      if (!(id in map)) return failed ? '—' : '…'
      return show(m, map[id]?.[m.key])
    },
    [map, failed, show]
  )

  const shownCols = useMemo(() => {
    if (!arranged) return cols
    const byKey = new Map(cols.map(c => [c.key, c]))
    return arranged.flatMap((a): DataCol<T>[] => {
      if (!a.extra) return byKey.has(a.key) ? [byKey.get(a.key)!] : []
      const m = extras.find(x => x.key === a.key)
      if (!m) return []
      const sortable = m.sortable && (server ? own?.sorts !== false : true)
      return [
        {
          key: `+${m.key}`,
          label: label(m),
          render: r => cell(m, r),
          num: NUMERIC.has(m.format),
          sortType: sortTypeOf(m),
          ...(sortable ? (server ? { sortParam: m.key } : { sort: (r: T) => sortValue(m, map[idRef.current(r)]?.[m.key]) }) : {}),
        },
      ]
    })
  }, [arranged, cols, extras, server, own?.sorts, label, cell, map])

  const lines = useCallback(
    (id: string): ReactNode =>
      extras.length ? (
        // Spans: the card may be a button.
        <span className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-start text-xs" data-own-lines="">
          {extras.map(m => (
            <span key={m.key} className="contents">
              <span className="text-foreground-muted">{label(m)}</span>
              <span className="truncate text-foreground">{id in map ? show(m, map[id]?.[m.key]) : failed ? '—' : '…'}</span>
            </span>
          ))}
        </span>
      ) : null,
    [extras, label, map, failed, show]
  )

  return { cols: shownCols, need, lines: extras.length ? lines : null, idOf: idRef, chosen: !!arranged }
}

/** Hands a phone list's cards their parts by row id (MobileListCard reads them by `ownId`). */
export function OwnColumnLines({ lines, card = null, children }: { lines: CardParts['lines']; card?: CardParts['card']; children: ReactNode }) {
  const value = useMemo(() => (lines || card ? { lines, card } : null), [lines, card])
  return <LinesCtx.Provider value={value}>{children}</LinesCtx.Provider>
}

/** The extra columns of one row, for a phone card; nothing outside a table with own columns. */
export function useOwnColumnLines(id: string | undefined): ReactNode {
  const parts = useContext(LinesCtx)
  return parts?.lines && id ? parts.lines(id) : null
}

/** The card body built from the person's columns, or null while they keep the list's standard ones. */
export function useColumnCard(id: string | undefined): ReactNode {
  const parts = useContext(LinesCtx)
  return parts?.card && id ? parts.card(id) : null
}

/** The same lines inside a card a table builds in place (`mobileCard`). */
export function OwnLines({ id }: { id: string }) {
  return <>{useOwnColumnLines(id)}</>
}

/** A `mobileCard`'s own content while the person keeps the standard columns; their columns once they chose. */
export function OwnCardBody({ id, children }: { id: string; children: ReactNode }) {
  const card = useColumnCard(id)
  const lines = useOwnColumnLines(id)
  return (
    <>
      {card ?? (
        <>
          {children}
          {lines}
        </>
      )}
    </>
  )
}

/** The export keys of the columns a person sees on a list, in order: for Export's "My columns". */
export function useShownColumnKeys(list: string | undefined): string[] | null {
  const st = useListColumnsState()
  const std = list ? st?.standard[list] : undefined
  const choice = list ? st?.choices[list] : undefined
  return useMemo(() => {
    if (!std?.length) return null
    const byKey = new Map(std.map(c => [c.key, c]))
    const keys = arrangeColumns(
      std.map(c => c.key),
      choice
    ).map(c => (c.extra ? c.key : (byKey.get(c.key)?.exportKey ?? c.key)))
    return [...new Set(keys)]
  }, [std, choice])
}
