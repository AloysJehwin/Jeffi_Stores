'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { SlidersHorizontal } from 'lucide-react'
import AdvancedFilterPanel, { fieldIsActive } from '@/components/admin/AdvancedFilterPanel'
import PickedBar from '@/components/admin/channels/PickedBar'
import { RunLine, useBulkRun } from '@/components/admin/kit/bulk-run'
import { Badge } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton } from '@/components/admin/kit/form'
import { InfiniteFooter, fetchJson, useInfiniteList } from '@/components/admin/kit/infinite'
import { SortBar, type SortCol } from '@/components/admin/kit/list-sort'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import { useActionToast } from '@/components/admin/kit/toast'
import type { SortDir } from '@/components/admin/sortOptions'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import type { AdvancedFilterField } from '@/lib/catalog/product-attribute-filters-shared'
import { poLeafKey } from '@/lib/purchasing/prefill'
import type { Leaf } from '@/lib/purchasing/supplier-catalogue'
import type { PickableProduct } from '@/lib/purchasing/supplier-products'
import { useDebounced } from '@admin/app/(admin)/admin/tasks/_components/board/use-debounced'
import { ListSearch, ProductCell } from '../../_components/SupplierProductParts'

/** Rows the list loads at a time. */
const PAGE = 30
/** Products one request puts on the list (the route's MAX_ADD). */
const PART = 500
const NONE: ReadonlyMap<string, Leaf> = new Map()
const keyOf = (p: Leaf) => poLeafKey(p.product_id, p.variant_id, p.sub_variant_id)
const leafOf = ({ product_id, variant_id, sub_variant_id }: Leaf): Leaf => ({ product_id, variant_id, sub_variant_id })

/**
 * Puts several of the store's products on the supplier's list at once, found with the product list's search, filters
 * and sort: tick some, or take all that match, and add them. More than one request takes go a part at a time.
 */
export default function AddProductsDialog({ supplierId, onClose, onAdded }: {
  supplierId: string
  onClose: () => void
  /** `done` false: some went on the list and the rest stays to do, so the dialog stays open. */
  onAdded: (added: number, done?: boolean) => void
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const tk = useTranslations('admin.kit')
  const fmt = useStoreFormatters()
  const toast = useActionToast()
  const canWrite = useCanWrite('inventory')
  const run = useBulkRun()
  const counted = (n: number) => ({ count: n, shown: fmt.number(n) })
  const api = `/api/admin/suppliers/${supplierId}/products`
  const [search, setSearch] = useState('')
  const q = useDebounced(search.trim(), 300)
  const [fields, setFields] = useState<AdvancedFilterField[] | null>(null)
  const [filters, setFilters] = useState('')
  const [showFilters, setShowFilters] = useState(false)
  const [sort, setSort] = useState<{ key: string | null; dir: SortDir }>({ key: null, dir: 'asc' })
  // Ticks stay while the search, the filters and the sort change.
  const [ticked, setTicked] = useState(NONE)
  const [allOf, setAllOf] = useState<{ query: string; size: number; more: number } | null>(null)
  const [free, setFree] = useState<{ query: string; n: number } | null>(null)
  const [picking, setPicking] = useState(false)
  const [saving, setSaving] = useState(false)

  // The product list's filters, as the line-item pickers load them: Status is left out, only active products are offered.
  useEffect(() => {
    let live = true
    fetchJson<{ fields?: AdvancedFilterField[] }>('/api/admin/filters/products/fields')
      .then(d => live && setFields(d.fields ?? []))
      .catch(() => live && setFields([]))
    return () => {
      live = false
    }
  }, [])

  const query = useMemo(() => {
    const p = new URLSearchParams(filters)
    p.set('pick', '1')
    if (q) p.set('q', q)
    if (sort.key) {
      p.set('sort', sort.key)
      p.set('dir', sort.dir)
    }
    return p.toString()
  }, [filters, q, sort])
  const list = useInfiniteList<PickableProduct>({
    key: query,
    pageSize: PAGE,
    getKey: keyOf,
    fetchPage: async (page, signal) => {
      const r = await fetchJson<{ rows: PickableProduct[]; total: number; free: number }>(`${api}?${query}&page=${page}&limit=${PAGE}`, signal)
      setFree({ query, n: r.free })
      return { rows: r.rows, total: r.total }
    },
  })

  const active = useMemo(() => {
    const params = new URLSearchParams(filters)
    return fields?.filter(f => fieldIsActive(f, params)).length ?? 0
  }, [fields, filters])
  const sorts: SortCol[] = [
    { key: 'name', label: t('products.columns.product') },
    { key: 'sku', label: t('products.columns.sku') },
    { key: 'category', label: t('products.columns.category') },
    { key: 'brand', label: t('products.columns.brand') },
    { key: 'price', label: t('products.columns.price'), type: 'number' },
    { key: 'stock', label: t('products.columns.stock') },
  ]
  const shownFree = list.rows.filter(p => !p.listed)
  const matching = free?.query === query ? free.n : 0
  const all = !!allOf && allOf.query === query && allOf.size === ticked.size
  const filtered = q || active ? 'yes' : 'no'

  function tick(rows: Leaf[], on: boolean) {
    setTicked(prev => {
      const next = new Map(prev)
      for (const p of rows) {
        if (on) next.set(keyOf(p), leafOf(p))
        else next.delete(keyOf(p))
      }
      return next
    })
  }

  // Every one that matches and is not on the list yet, up to what one answer names.
  async function pickAll() {
    setPicking(true)
    try {
      const r = await fetchJson<{ leaves: Leaf[]; more: number }>(`${api}?${query}&keys=1`)
      setTicked(new Map(r.leaves.map(l => [keyOf(l), leafOf(l)] as const)))
      setAllOf({ query, size: r.leaves.length, more: r.more })
    } catch (e) {
      toast.error((e as Error)?.message || tk('actions.failed'))
    } finally {
      setPicking(false)
    }
  }

  const post = (items: Leaf[]) =>
    fetchJson<{ added: number }>(api, undefined, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
    })

  async function save() {
    const items = [...ticked.values()]
    if (items.length > PART) return saveMany(items)
    run.close()
    setSaving(true)
    try {
      const { added } = await post(items)
      toast.success(t('suppliers.products.addedToast', counted(added)))
      onAdded(added)
    } catch (e) {
      toast.error((e as Error)?.message || t('suppliers.products.addFailed'))
      setSaving(false)
    }
  }

  // A part at a time: what went is on the list even when the rest is stopped or refused, and stays ticked off.
  async function saveMany(items: Leaf[]) {
    run.begin(t('suppliers.products.pick.adding', counted(items.length)), items.length)
    let added = 0
    let error: string | undefined
    const out = await run.parts(items, PART, async part => {
      try {
        added += (await post(part)).added
        return true
      } catch (e) {
        error = (e as Error)?.message || t('suppliers.products.addFailed')
        return false
      }
    })
    if (!out.stopped && !error) {
      run.close()
      toast.success(t('suppliers.products.addedToast', counted(added)))
      onAdded(added)
      return
    }
    tick(items.slice(0, out.done), false)
    setAllOf(null)
    const of = { done: counted(out.done).shown, total: counted(items.length).shown }
    run.finish({
      tone: out.done ? 'warning' : 'error',
      lines: [
        ...(out.done ? [t('suppliers.products.addedToast', counted(added))] : []),
        error ? tk('listTools.run.broke', { ...of, reason: error }) : tk('listTools.run.stopped', of),
      ],
    })
    if (out.done) {
      onAdded(added, false)
      list.reload()
    }
  }

  return (
    <Dialog
      open
      onClose={() => !run.running && onClose()}
      size="xl"
      title={t('suppliers.products.add')}
      description={t('suppliers.products.addHint')}
      footer={
        <>
          <FormButton type="button" variant="secondary" disabled={run.running} onClick={onClose}>{tc('actions.cancel')}</FormButton>
          <FormButton type="button" disabled={!canWrite || !ticked.size || run.running} pending={saving} pendingLabel={tc('status.saving')} onClick={() => void save()}>
            {t('suppliers.products.addCount', counted(ticked.size))}
          </FormButton>
        </>
      }
    >
      {/* Phones: the sheet takes the screen's height; the count stays on the main button below. */}
      <div className="min-h-[28rem] space-y-3 max-md:min-h-[calc(92dvh-14rem-env(safe-area-inset-bottom,0px))]">
        <div className="flex flex-wrap items-center gap-2">
          <ListSearch value={search} onChange={setSearch} placeholder={t('suppliers.products.pickSearch')} />
          <button
            type="button"
            onClick={() => setShowFilters(o => !o)}
            disabled={!fields?.length}
            aria-expanded={showFilters}
            aria-label={active ? tk('filters.titleCount', { count: active }) : tk('filters.title')}
            title={tk('filters.title')}
            className={`control-md shrink-0 border disabled:opacity-50 ${active ? 'gap-1 px-2 border-accent-500/50 bg-accent-500/5 text-accent-600' : 'control-icon border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            {active > 0 && <span className="text-xs font-semibold tabular-nums">{active}</span>}
          </button>
          <SortBar wide cols={sorts} sort={sort.key} dir={sort.dir} onChange={(key, dir) => setSort({ key, dir: dir ?? 'asc' })} className="max-sm:w-full sm:w-60" />
        </div>
        {!!fields?.length && (
          <AdvancedFilterPanel
            fields={fields}
            mode="content"
            forceExpanded={showFilters}
            valuesEndpoint="/api/admin/filters/products/values"
            noun={t('suppliers.products.noun')}
            query={filters}
            onQueryChange={setFilters}
            onClose={() => setShowFilters(false)}
          />
        )}
        {ticked.size > 0 && (
          <PickedBar
            all={all}
            number={ticked.size}
            total={matching}
            busy={picking || run.running}
            onAll={() => void pickAll()}
            onClear={() => {
              setTicked(NONE)
              setAllOf(null)
            }}
            words={{
              matching: t('suppliers.products.pick.matching', { filtered, count: fmt.number(matching) }),
              all: t('suppliers.products.pick.allPicked', { filtered, count: fmt.number(ticked.size) }),
            }}
          >
            {null}
          </PickedBar>
        )}
        {all && !!allOf?.more && <p className="text-sm text-foreground-muted">{t('suppliers.products.pick.capped', { shown: fmt.number(ticked.size) })}</p>}
        <RunLine run={run} />
        {list.loading ? (
          <LoadingLines lines={8} />
        ) : !list.rows.length ? (
          <p role={list.error ? 'alert' : undefined} className={`py-8 text-center text-sm ${list.error ? 'text-red-600 dark:text-red-400' : 'text-foreground-muted'}`}>
            {list.error || t('suppliers.products.pickNone')}
          </p>
        ) : (
          <>
            {shownFree.length > 1 && (
              <label className="flex min-h-control cursor-pointer items-center gap-3 border-b border-border-default pb-2 text-sm text-foreground-secondary">
                <input type="checkbox" className="h-4 w-4 shrink-0 accent-accent-500" checked={shownFree.every(p => ticked.has(keyOf(p)))} onChange={e => tick(shownFree, e.target.checked)} />
                {tk('table.selectAll')}
              </label>
            )}
            <ul className="divide-y divide-border-default">
              {list.rows.map(p => (
                <li key={keyOf(p)}>
                  <label className={`flex items-center gap-3 py-2 text-sm ${p.listed ? 'opacity-60' : 'cursor-pointer'}`}>
                    <input
                      type="checkbox"
                      className="h-4 w-4 shrink-0 accent-accent-500"
                      checked={p.listed || ticked.has(keyOf(p))}
                      disabled={p.listed}
                      onChange={e => tick([p], e.target.checked)}
                    />
                    <div className="min-w-0 flex-1"><ProductCell p={p} /></div>
                    {p.listed && <Badge tone="muted">{t('suppliers.products.onList')}</Badge>}
                  </label>
                </li>
              ))}
            </ul>
            <InfiniteFooter shown={list.rows.length} control={list} noun={t('suppliers.products.noun')} />
          </>
        )}
      </div>
    </Dialog>
  )
}
