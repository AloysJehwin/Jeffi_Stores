'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Search, SlidersHorizontal } from 'lucide-react'
import { activeCount } from '@jeffi/list-filters/client'
import type { FilterField } from '@jeffi/list-filters/client'
import AdvancedFilterPanel from '@/components/admin/AdvancedFilterPanel'
import { Dialog, EmptyState, ErrorState, FormButton, api } from '@/components/admin/kit'
import { Sk } from '@/components/admin/kit/skeleton'
import { useHasScopes } from '@/contexts/AdminScopesContext'
import { DEFAULT_CURRENCY, DEFAULT_LOCALE, numberTagFor } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useIsMobile } from '@/hooks/useIsMobile'
import { regionFields, regionPlaceholder } from '@/lib/filters/region'
import { BROWSE_KINDS, KIND_FILTERS, KIND_SCOPE, type BrowseKind } from '@/lib/team-hub/kinds'
import type { RecordBrowsePage, RecordCard, RecordHit, RecordKind, RecordRef } from '@/lib/team-hub/types'
import { pill, RecordChip } from './RecordCards'
import { useRecordSearch } from './RecordPicker'
import { KIND_META, amountText, recordKey } from './records'
import { chipCls, day, softField } from './shared'

type Pick = RecordRef & { title: string }
type Tab = 'all' | BrowseKind

export interface RecordBrowserProps {
  open: boolean
  onClose: () => void
  apiBase: string
  /** How many more records the message can take. */
  limit: number
  attached: RecordRef[]
  onShare: (picks: Pick[]) => void
}

const SCOPES = [...new Set(BROWSE_KINDS.map(k => KIND_SCOPE[k]))]
const lower = (s: string) => (/^[A-Z]{2,}/.test(s) ? s : s.toLowerCase())

/** One selectable row: a checkbox, the product photo or the kind's tile, and what the card shows. */
function Row({ kind, title, subtitle, image, status, amount, from, stock, date, checked, added, blocked, onToggle }: { kind: RecordKind; title: string; subtitle?: string | null; image?: string | null; status?: string | null; amount?: number | null; from?: boolean; stock?: number | null; date?: string | null; checked: boolean; added: boolean; blocked: boolean; onToggle: () => void }) {
  const region = useStoreConfig().region
  const Icon = KIND_META[kind].icon
  const off = added || (blocked && !checked)
  return (
    <li>
      <label className={`flex items-center gap-3 rounded-xl border px-3 py-2 ${checked || added ? 'border-violet-400/60 bg-violet-500/5' : 'border-border-default bg-surface hover:bg-surface-secondary'} ${off ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}>
        <input type="checkbox" aria-label={`Select ${title}`} checked={checked || added} disabled={off} onChange={onToggle} className="h-4 w-4 shrink-0 accent-violet-500" />
        {kind === 'product' && image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={image} alt="" className="h-11 w-11 shrink-0 rounded-lg bg-surface-secondary object-cover" />
        ) : (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-300">
            <Icon className="h-[18px] w-[18px]" aria-hidden />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-foreground">{title}</span>
          {subtitle && <span className="block truncate text-xs text-foreground-secondary">{subtitle}</span>}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1 text-end">
          <span className="flex items-center gap-1.5">
            {added && (
              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-violet-600 dark:text-violet-300">
                <Check className="h-3 w-3" aria-hidden />
                Added
              </span>
            )}
            {status && <span className={pill}>{status.replace(/_/g, ' ')}</span>}
          </span>
          <span className="flex items-center gap-2 text-xs text-foreground-muted">
            {amount != null && <span className="font-medium tabular-nums text-foreground">{`${from ? 'From ' : ''}${amountText(amount, region?.currency)}`}</span>}
            {kind === 'product' && stock != null && <span>{stock > 0 ? `${stock} in stock` : 'Out of stock'}</span>}
            {date && <span>{day(date, region?.timeZone)}</span>}
          </span>
        </span>
      </label>
    </li>
  )
}

const Skeletons = () => (
  <ul className="space-y-2" aria-busy="true" aria-label="Loading records">
    {Array.from({ length: 6 }, (_, i) => (
      <li key={i} className="flex items-center gap-3 rounded-xl border border-border-default px-3 py-2.5">
        <Sk className="h-4 w-4" />
        <Sk className="h-9 w-9 rounded-lg" />
        <div className="flex-1 space-y-1.5">
          <Sk className="h-3 w-40" />
          <Sk className="h-2.5 w-24" />
        </div>
      </li>
    ))}
  </ul>
)

interface PaneProps {
  apiBase: string
  filtersBase: string
  picked: Map<string, Pick>
  addedKeys: Set<string>
  blocked: boolean
  onToggle: (p: Pick) => void
}

/** "All": one quick search across kinds. */
function AllPane({ apiBase, picked, addedKeys, blocked, onToggle }: PaneProps) {
  const [q, setQ] = useState('')
  const { hits, loading } = useRecordSearch(apiBase, q)
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-border-default p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" aria-hidden />
          <input autoFocus aria-label="Search records" placeholder="Order number, customer, product" value={q} onChange={e => setQ(e.target.value)} className={`${softField} ps-9`} />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {!hits.length ? (
          <p className="px-1 py-6 text-center text-sm text-foreground-muted">{loading ? 'Searching' : q.trim() ? 'No matching records' : 'Search every kind of record, or pick a type to browse'}</p>
        ) : (
          <ul className="space-y-2">
            {hits.map((h: RecordHit) => (
              <Row key={recordKey(h)} kind={h.kind} title={h.title} subtitle={[KIND_META[h.kind].label, h.subtitle].filter(Boolean).join(' · ')} checked={picked.has(recordKey(h))} added={addedKeys.has(recordKey(h))} blocked={blocked} onToggle={() => onToggle({ kind: h.kind, id: h.id, title: h.title })} />
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

interface Loaded {
  rows: RecordCard[]
  page: number
  hasMore: boolean
  count: number
  capped: boolean
  status: 'loading' | 'ready' | 'error'
  more: boolean
}
const FRESH: Loaded = { rows: [], page: 0, hasMore: false, count: 0, capped: false, status: 'loading', more: false }

/** One kind: its list's search box and advanced filters, paged from `records/browse`. */
function KindPane({ kind, query, onQuery, apiBase, filtersBase, picked, addedKeys, blocked, onToggle }: PaneProps & { kind: BrowseKind; query: string; onQuery: (q: string) => void }) {
  const cfg = KIND_FILTERS[kind]
  const meta = KIND_META[kind]
  const phone = useIsMobile()
  const region = useStoreConfig().region
  const { param } = cfg.search
  const placeholder = regionPlaceholder(cfg.search.placeholder, region)
  const [term, setTerm] = useState(() => new URLSearchParams(query).get(param) ?? '')
  const [listFields, setFields] = useState<FilterField[]>(cfg.fields)
  const fields = useMemo(() => regionFields(listFields, region), [listFields, region])
  const [showFilters, setShowFilters] = useState(false)
  const [sheet, setSheet] = useState(false)
  const [data, setData] = useState<Loaded>(FRESH)
  const [nonce, setNonce] = useState(0)
  const gen = useRef(0)

  // Products' fields are built per store.
  useEffect(() => {
    if (!cfg.fieldsUrl) return
    let live = true
    api<{ fields?: FilterField[] }>(cfg.fieldsUrl.replace(/^\/api\/admin\/filters/, filtersBase)).then(
      r => live && setFields(r.ok ? r.data.fields ?? [] : []),
      () => live && setFields([])
    )
    return () => {
      live = false
    }
  }, [cfg.fieldsUrl, filtersBase])

  // The box writes its param into the tab's query once typing pauses.
  useEffect(() => {
    const p = new URLSearchParams(query)
    if (term === (p.get(param) ?? '')) return
    const t = setTimeout(() => {
      if (term) p.set(param, term)
      else p.delete(param)
      onQuery(p.toString())
    }, 250)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term, query, param])

  const fetchPage = useCallback(
    (page: number) => api<RecordBrowsePage>(`${apiBase}/records/browse?kind=${kind}&page=${page}&filters=${encodeURIComponent(query)}`).catch(() => ({ ok: false as const, data: {} as RecordBrowsePage })),
    [apiBase, kind, query]
  )

  useEffect(() => {
    const mine = ++gen.current
    setData(FRESH)
    void fetchPage(1).then(r => {
      if (mine !== gen.current) return
      setData(r.ok ? { rows: r.data.rows ?? [], page: 1, hasMore: !!r.data.hasMore, count: r.data.count ?? 0, capped: !!r.data.capped, status: 'ready', more: false } : { ...FRESH, status: 'error' })
    })
  }, [fetchPage, nonce])

  const loadMore = async () => {
    const mine = gen.current
    setData(d => ({ ...d, more: true }))
    const r = await fetchPage(data.page + 1)
    if (mine !== gen.current) return
    setData(d => {
      if (!r.ok) return { ...d, more: false }
      const seen = new Set(d.rows.map(recordKey))
      return { ...d, rows: [...d.rows, ...(r.data.rows ?? []).filter(c => !seen.has(recordKey(c)))], page: d.page + 1, hasMore: !!r.data.hasMore, more: false }
    })
  }

  const clearAll = () => {
    setTerm('')
    onQuery('')
  }

  const sp = useMemo(() => new URLSearchParams(query), [query])
  const nFilters = activeCount(sp, fields)
  const valuesEndpoint = `${filtersBase}/${cfg.entity}/values`
  const shown = data.rows.filter(c => c.access === 'ok')
  const plural = lower(meta.plural)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-2 border-b border-border-default p-3">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" aria-hidden />
            <input autoFocus aria-label={`Search ${plural}`} placeholder={placeholder} value={term} onChange={e => setTerm(e.target.value)} className={`${softField} ps-9`} />
          </div>
          <button
            type="button"
            aria-expanded={phone ? sheet : showFilters}
            onClick={() => (phone ? setSheet(true) : setShowFilters(o => !o))}
            className={`inline-flex h-9 max-md:h-control shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${showFilters || nFilters ? 'border-violet-400/60 bg-violet-500/10 text-violet-700 dark:text-violet-300' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden />
            {nFilters ? `Filters (${nFilters})` : 'Filters'}
          </button>
        </div>
        {!phone && showFilters && fields.length > 0 && (
          <div className="rounded-xl border border-border-default bg-surface p-3">
            <AdvancedFilterPanel fields={fields} mode="content" forceExpanded chips={false} compact noun={meta.plural} valuesEndpoint={valuesEndpoint} query={query} onQueryChange={onQuery} onClose={() => setShowFilters(false)} />
          </div>
        )}
        {nFilters > 0 && <AdvancedFilterPanel fields={fields} mode="content" chips noun={meta.plural} valuesEndpoint={valuesEndpoint} query={query} onQueryChange={onQuery} />}
        {phone && <AdvancedFilterPanel fields={fields} mode="sheet" open={sheet} onClose={() => setSheet(false)} title={`Filter ${plural}`} noun={meta.plural} valuesEndpoint={valuesEndpoint} query={query} onQueryChange={onQuery} />}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {data.status === 'loading' ? (
          <Skeletons />
        ) : data.status === 'error' ? (
          <ErrorState
            bare
            title={`Could not load ${plural}`}
            actionNode={
              <FormButton type="button" variant="secondary" onClick={() => setNonce(n => n + 1)}>
                Retry
              </FormButton>
            }
          />
        ) : !shown.length && !data.hasMore ? (
          <EmptyState
            bare
            title={query ? `No ${plural} match these filters` : `No ${plural} yet`}
            actionNode={
              query ? (
                <FormButton type="button" variant="secondary" onClick={clearAll}>
                  Clear filters
                </FormButton>
              ) : undefined
            }
          />
        ) : (
          <>
            <p className="mb-2 px-1 text-xs text-foreground-muted" aria-live="polite">{`${data.count.toLocaleString(numberTagFor(region?.currency ?? DEFAULT_CURRENCY, DEFAULT_LOCALE))}${data.capped ? '+' : ''} ${data.count === 1 && !data.capped ? lower(meta.label) : plural}`}</p>
            <ul className="space-y-2">
              {shown.map(c => {
                const key = recordKey(c)
                const title = c.title || meta.label
                return <Row key={key} kind={c.kind} title={title} subtitle={c.subtitle} image={c.image} status={c.status} amount={c.kind === 'product' ? c.price : c.amount} from={c.from} stock={c.stock} date={c.date} checked={picked.has(key)} added={addedKeys.has(key)} blocked={blocked} onToggle={() => onToggle({ kind: c.kind, id: c.id, title })} />
              })}
            </ul>
            {data.hasMore && (
              <div className="flex justify-center py-3">
                <FormButton type="button" variant="secondary" pending={data.more} pendingLabel="Loading" onClick={() => void loadMore()}>
                  Load more
                </FormButton>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/** "Share a record": a tab per record kind with that list's own search and filters; picks carry across tabs. */
export default function RecordBrowser({ open, onClose, apiBase, limit, attached, onShare }: RecordBrowserProps) {
  const can = useHasScopes(SCOPES)
  const kinds = BROWSE_KINDS.filter(k => can[KIND_SCOPE[k]])
  const [tab, setTab] = useState<Tab>('all')
  const [queries, setQueries] = useState<Partial<Record<BrowseKind, string>>>({})
  const [picked, setPicked] = useState<Map<string, Pick>>(new Map())
  const filtersBase = apiBase.replace(/\/team-hub$/, '/filters')
  const addedKeys = useMemo(() => new Set(attached.map(recordKey)), [attached])

  useEffect(() => {
    if (open) setPicked(new Map())
  }, [open])

  const toggle = useCallback(
    (p: Pick) => {
      setPicked(m => {
        const next = new Map(m)
        const k = recordKey(p)
        if (next.has(k)) next.delete(k)
        else if (next.size < limit) next.set(k, p)
        return next
      })
    },
    [limit]
  )

  const active: Tab = tab === 'all' || kinds.includes(tab) ? tab : 'all'
  const full = picked.size >= limit
  const share = () => {
    onShare([...picked.values()])
    onClose()
  }
  const shared = { apiBase, filtersBase, picked, addedKeys, blocked: full, onToggle: toggle }
  const railBtn = (on: boolean) => `${chipCls(on)} gap-2 md:h-9 md:w-full md:justify-start md:rounded-lg md:px-3 md:text-sm ${on ? '' : 'md:bg-transparent md:hover:bg-surface-secondary'}`

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="full"
      title="Share a record"
      footer={
        <>
          <div className="me-auto flex min-w-0 flex-1 flex-col gap-1 max-md:basis-full">
            {picked.size > 0 && (
              <div className="flex gap-1.5 overflow-x-auto pb-0.5" aria-label="Selected records">
                {[...picked.values()].map(p => (
                  <RecordChip key={recordKey(p)} record={p} label={p.title} onRemove={() => toggle(p)} />
                ))}
              </div>
            )}
            {full && <p className="text-xs text-foreground-muted">{limit <= 0 ? 'This message already carries the most records it can' : 'That is the most records one message can carry'}</p>}
          </div>
          <FormButton type="button" variant="secondary" onClick={onClose}>
            Cancel
          </FormButton>
          <FormButton type="button" disabled={picked.size === 0} onClick={share}>
            {picked.size ? `Share ${picked.size}` : 'Share'}
          </FormButton>
        </>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <nav aria-label="Record type" className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-border-default p-2 md:w-56 md:flex-col md:gap-0.5 md:overflow-y-auto md:overflow-x-visible md:border-b-0 md:border-e md:p-2.5">
          <button type="button" aria-pressed={active === 'all'} onClick={() => setTab('all')} className={railBtn(active === 'all')}>
            <Search className="hidden h-4 w-4 md:block" aria-hidden />
            All
          </button>
          {kinds.map(k => {
            const Icon = KIND_META[k].icon
            return (
              <button key={k} type="button" aria-pressed={active === k} onClick={() => setTab(k)} className={railBtn(active === k)}>
                <Icon className="hidden h-4 w-4 md:block" aria-hidden />
                {KIND_META[k].plural}
              </button>
            )
          })}
        </nav>
        {active === 'all' ? <AllPane key="all" {...shared} /> : <KindPane key={active} kind={active} query={queries[active] ?? ''} onQuery={q => setQueries(m => ({ ...m, [active]: q }))} {...shared} />}
      </div>
    </Dialog>
  )
}
