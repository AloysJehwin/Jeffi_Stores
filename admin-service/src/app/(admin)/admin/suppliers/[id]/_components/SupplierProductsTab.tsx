'use client'

import { useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Plus } from 'lucide-react'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import PickedBar, { pickedCls } from '@/components/admin/channels/PickedBar'
import { RunLine, useBulkRun } from '@/components/admin/kit/bulk-run'
import { Badge, TabAction } from '@/components/admin/kit/core'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import { fetchJson } from '@/components/admin/kit/infinite'
import { EMBEDDED_PAGE_SIZE, usePagedList } from '@/components/admin/kit/pager'
import type { Tone } from '@/components/admin/kit/tones'
import { useActionToast } from '@/components/admin/kit/toast'
import { poLeafKey } from '@/lib/purchasing/prefill'
import type { Leaf } from '@/lib/purchasing/supplier-catalogue'
import type { ProductOrigin, SupplierProduct } from '@/lib/purchasing/supplier-products'
import { useDebounced } from '@admin/app/(admin)/admin/tasks/_components/board/use-debounced'
import { ListSearch, ProductCell } from '../../_components/SupplierProductParts'
import AddProductsDialog from './AddProductsDialog'

const ORIGIN_TONE: Record<ProductOrigin, Tone> = { bought: 'green', ordered: 'blue', added: 'muted', price_list: 'amber' }
const muted = 'text-xs text-foreground-muted'
/** Products one request takes off the list. */
const PART = 100
type Ticked = ReadonlyMap<string, Leaf>
const NONE: Ticked = new Map()
const keyOf = (p: SupplierProduct) => poLeafKey(p.product_id, p.variant_id, p.sub_variant_id)
const leafOf = (p: SupplierProduct): Leaf => ({ product_id: p.product_id, variant_id: p.sub_variant_id ? null : p.variant_id, sub_variant_id: p.sub_variant_id })

/** The supplier's own products, ready for their next purchase order: what was bought from them by itself, the rest added
 *  here. A change counts at once, outside the supplier's draft. Ticked products, or all that match the search, come off
 *  the list in one go, a part at a time. */
export default function SupplierProductsTab({ supplierId, canWrite, onCount }: {
  supplierId: string
  canWrite: boolean
  /** How many products came or went. */
  onCount: (change: number) => void
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const tk = useTranslations('admin.kit')
  const fmt = useStoreFormatters()
  const india = useStoreIsIndia()
  const toast = useActionToast()
  const confirm = useConfirm()
  const run = useBulkRun()
  const counted = (n: number) => ({ count: n, shown: fmt.number(n) })
  const api = `/api/admin/suppliers/${supplierId}/products`
  const [search, setSearch] = useState('')
  const q = useDebounced(search.trim(), 300)
  const [adding, setAdding] = useState(false)
  const list = usePagedList<SupplierProduct>({
    key: `${supplierId}|${q}`,
    fetchPage: (page, signal) => fetchJson(`${api}?${new URLSearchParams({ page: String(page), limit: String(EMBEDDED_PAGE_SIZE), q })}`, signal),
  })
  const total = list.pager.total ?? 0

  const [ticked, setTicked] = useState<Ticked>(NONE)
  const [all, setAll] = useState(false)
  const [tickedFor, setTickedFor] = useState(q)
  if (tickedFor !== q) {
    setTickedFor(q)
    setTicked(NONE)
    setAll(false)
  }
  const pick = (next: ReadonlySet<string>) => {
    setAll(false)
    const shown = new Map(list.rows.map(p => [keyOf(p), leafOf(p)]))
    setTicked(prev => {
      const m = new Map<string, Leaf>()
      for (const k of next) {
        const leaf = prev.get(k) ?? shown.get(k)
        if (leaf) m.set(k, leaf)
      }
      return m
    })
  }
  const selected = useMemo(() => new Set(ticked.keys()), [ticked])

  async function removeMany() {
    const count = all ? total : ticked.size
    const sure = await confirm({
      title: t('suppliers.products.bulk.title', counted(count)),
      message: t('suppliers.products.bulk.message'),
      confirmLabel: tc('actions.remove'),
      variant: 'danger',
    })
    if (!sure) return
    run.begin(t('suppliers.products.bulk.removing', counted(count)))
    let leaves = [...ticked.values()]
    let more = 0
    if (all) {
      try {
        const r = await fetchJson<{ leaves: Leaf[]; more: number }>(`${api}?${new URLSearchParams({ keys: '1', q })}`)
        leaves = r.leaves
        more = r.more
      } catch (e: any) {
        return run.finish({ tone: 'error', lines: [e?.message || tk('actions.failed')] })
      }
    }
    let removed = 0
    let missing = 0
    let error: string | undefined
    const out = await run.parts(leaves, PART, async part => {
      try {
        const r = await fetchJson<{ removed: number; missing: number }>(api, undefined, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ remove: part }),
        })
        removed += r.removed
        missing += r.missing
        return true
      } catch (e: any) {
        error = e?.message || tk('actions.failed')
        return false
      }
    })
    if (removed) onCount(-removed)
    // What went comes off the ticks; what a Stop or a refusal left stays ticked, and "all that match" stays chosen.
    if (!all) {
      const went = new Set([...ticked.keys()].slice(0, out.done))
      setTicked(prev => new Map([...prev].filter(([k]) => !went.has(k))))
    } else if (!out.stopped && !error) pick(new Set())
    list.reload()
    const of = { done: fmt.number(out.done), total: fmt.number(leaves.length) }
    const lines = [
      removed || !error ? t('suppliers.products.bulk.removed', counted(removed)) : '',
      missing ? t('suppliers.products.bulk.missing', counted(missing)) : '',
      error ? tk('listTools.run.broke', { ...of, reason: error }) : out.stopped ? tk('listTools.run.stopped', of) : '',
      more ? t('suppliers.products.bulk.more', counted(more)) : '',
    ].filter(Boolean)
    run.finish({ tone: error && !removed ? 'error' : error || out.stopped || more ? 'warning' : 'success', lines })
  }

  async function remove(p: SupplierProduct) {
    const leaf = new URLSearchParams({ product_id: p.product_id })
    if (p.sub_variant_id) leaf.set('sub_variant_id', p.sub_variant_id)
    else if (p.variant_id) leaf.set('variant_id', p.variant_id)
    try {
      await fetchJson(`${api}?${leaf}`, undefined, { method: 'DELETE' })
      toast.success(t('suppliers.products.removed'))
      onCount(-1)
      if (ticked.has(keyOf(p))) pick(new Set([...ticked.keys()].filter(k => k !== keyOf(p))))
      list.reload()
    } catch (e: any) {
      toast.error(e?.message || t('suppliers.catalogue.removeFailed'))
    }
  }

  const cols: DataCol<SupplierProduct>[] = [
    { key: 'product', label: t('suppliers.detail.cols.product'), wrap: true, render: p => <ProductCell p={p} link /> },
    {
      key: 'bought',
      label: t('suppliers.products.colLastBought'),
      num: true,
      render: p =>
        p.last_bought_on ? (
          <div>
            <div className="font-semibold text-foreground">{fmt.money(p.last_bought_price ?? 0, { fractionDigits: 2 })}</div>
            <div className={muted}>{[fmt.date(p.last_bought_on), india && t('suppliers.catalogue.exGst')].filter(Boolean).join(' · ')}</div>
          </div>
        ) : (
          <span className={muted}>{t('suppliers.products.notBought')}</span>
        ),
    },
    {
      key: 'origin',
      label: t('suppliers.products.colOrigin'),
      // i18n-keys: admin.commerce.suppliers.products.origin.*
      render: p => <Badge tone={ORIGIN_TONE[p.origin]}>{t(`suppliers.products.origin.${p.origin}`)}</Badge>,
    },
  ]

  const addAction = (inline?: boolean) => (
    <TabAction inline={inline} icon={<Plus className="h-4 w-4" />} label={t('suppliers.products.add')} onClick={() => setAdding(true)} />
  )

  return (
    <div className="space-y-4">
      {canWrite && addAction()}
      <p className="text-sm text-foreground-muted">{t('suppliers.products.hint')}</p>
      <div className="flex">
        <ListSearch value={search} onChange={setSearch} placeholder={t('suppliers.catalogue.search')} />
      </div>
      {canWrite && selected.size > 0 && (
        <PickedBar
          all={all}
          number={all ? total : ticked.size}
          total={total}
          busy={run.running}
          onAll={() => setAll(true)}
          onClear={() => pick(new Set())}
          words={{
            matching: t('suppliers.products.bulk.matching', { search: q ? 'yes' : 'no', count: fmt.number(total) }),
            all: t('suppliers.products.bulk.allPicked', { search: q ? 'yes' : 'no', count: fmt.number(total) }),
          }}
        >
          <button type="button" onClick={() => void removeMany()} disabled={run.running} className={pickedCls}>
            {t('suppliers.products.bulk.remove')}
          </button>
        </PickedBar>
      )}
      <RunLine run={run} />
      <DataTable
        autoCards
        rows={list.rows}
        cols={cols}
        rowKey={keyOf}
        selectable={canWrite}
        selection={{ selected, all, onChange: pick }}
        pager={list.pager}
        noun={t('suppliers.products.noun')}
        loading={list.loading}
        error={list.error}
        rowActions={p => [
          {
            key: 'remove',
            kind: 'delete',
            label: tc('actions.remove'),
            scope: 'inventory:write',
            confirm: {
              title: t('suppliers.products.removeTitle'),
              message: t('suppliers.products.removeMessage', { product: [p.product_name, p.variant_name, p.sub_variant_name].filter(Boolean).join(' / ') }),
              confirmLabel: tc('actions.remove'),
              variant: 'danger',
            },
            onSelect: () => remove(p),
          },
        ]}
        empty={
          q
            ? t('suppliers.products.noMatch')
            : { title: t('suppliers.products.empty'), body: t('suppliers.products.emptyHint'), actionNode: canWrite ? addAction(true) : undefined }
        }
      />
      {adding && (
        <AddProductsDialog
          supplierId={supplierId}
          onClose={() => setAdding(false)}
          onAdded={(added, done = true) => {
            if (done) setAdding(false)
            onCount(added)
            list.reload()
          }}
        />
      )}
    </div>
  )
}
