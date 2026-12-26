'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ChevronDown, ChevronUp, ListPlus, Plus } from 'lucide-react'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { Card } from '@/components/admin/kit/layout'
import { Badge } from '@/components/admin/kit/core'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import { NumberInput } from '@/components/admin/kit/form'
import { fetchJson } from '@/components/admin/kit/infinite'
import { EMBEDDED_PAGE_SIZE, usePagedList } from '@/components/admin/kit/pager'
import { ap } from '@/lib/shared/admin-path'
import { poLeafKey } from '@/lib/purchasing/prefill'
import type { SupplierProduct } from '@/lib/purchasing/supplier-products'
import { useDebounced } from '@admin/app/(admin)/admin/tasks/_components/board/use-debounced'
import { ListSearch, ProductCell } from '@admin/app/(admin)/admin/suppliers/_components/SupplierProductParts'

export type CataloguePick = { row: SupplierProduct; qty: number }

interface PanelProps {
  supplierId: string
  supplierName: string
  /** Leaf keys (poLeafKey) already on the PO. */
  onPo: Set<string>
  onAdd: (picks: CataloguePick[]) => void
}

const rowKey = (r: SupplierProduct) => poLeafKey(r.product_id, r.line_variant_id, r.sub_variant_id)
const defaultQty = (r: SupplierProduct) => Math.max(1, r.suggested_qty || r.moq || 1)
const productsHref = (supplierId: string) => ap(`/admin/suppliers/${supplierId}/view?tab=products`)
const check = 'h-4 w-4 accent-accent-500 disabled:opacity-50'

/** The chosen supplier's own products above the PO lines: closed at first, a page at a time once open.
 *  One supplier's panel; another supplier needs another `key`. */
export default function SupplierProductsPanel({ supplierId, supplierName, onPo, onAdd }: PanelProps) {
  const t = useTranslations('admin.commerce')
  const fmt = useStoreFormatters()
  // undefined while asking, null when it couldn't be counted.
  const [total, setTotal] = useState<number | null>()
  const [open, setOpen] = useState(false)
  // Once opened the list stays, so closing the card keeps its page, ticks and quantities.
  const [opened, setOpened] = useState(false)
  const [days, setDays] = useState(30)

  useEffect(() => {
    const ctl = new AbortController()
    fetchJson<{ total: number }>(`/api/admin/suppliers/${supplierId}/products?count=1`, ctl.signal)
      .then(j => setTotal(j.total))
      .catch(() => !ctl.signal.aborted && setTotal(null))
    return () => ctl.abort()
  }, [supplierId])

  if (total === undefined) return null
  if (total === 0)
    return (
      <p className="text-sm text-foreground-muted">
        {t('purchaseOrders.supplierProducts.empty')}{' '}
        <Link href={productsHref(supplierId)} className="text-accent-500 hover:underline">{t('purchaseOrders.supplierProducts.openCatalogue')}</Link>
      </p>
    )

  // Only active suppliers are named: a draft's can have been switched off since.
  const title = supplierName ? t('purchaseOrders.supplierProducts.title', { supplier: supplierName }) : t('suppliers.edit.tabs.products')
  // Enter in the search or a quantity must not submit the PO form around the panel.
  return (
    <div onKeyDown={e => e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT' && e.preventDefault()}>
      <Card
        flush
        title={total == null ? title : `${title} (${fmt.number(total)})`}
        hint={open ? t('purchaseOrders.supplierProducts.hint', { days }) : undefined}
        action={
          <button
            type="button"
            onClick={() => {
              setOpen(o => !o)
              setOpened(true)
            }}
            aria-expanded={open}
            className="control-sm border border-border-default font-medium text-foreground-secondary hover:bg-surface-secondary"
          >
            {open ? t('purchaseOrders.supplierProducts.hide') : t('purchaseOrders.supplierProducts.show')}
            {open ? <ChevronUp className="h-4 w-4" aria-hidden /> : <ChevronDown className="h-4 w-4" aria-hidden />}
          </button>
        }
      >
        {opened && (
          <div hidden={!open}>
            <ProductList supplierId={supplierId} onPo={onPo} onAdd={onAdd} days={days} onDays={setDays} />
          </div>
        )}
      </Card>
    </div>
  )
}

/** The list inside the card: stock, stock on order and recent sales per product, with the reorder suggestion;
 *  a product goes onto the PO at the supplier's price. */
function ProductList({ supplierId, onPo, onAdd, days, onDays }: Omit<PanelProps, 'supplierName'> & { days: number; onDays: (days: number) => void }) {
  const t = useTranslations('admin.commerce')
  const tk = useTranslations('admin.kit')
  const fmt = useStoreFormatters()
  const india = useStoreIsIndia()
  const api = `/api/admin/suppliers/${supplierId}/products`
  const [search, setSearch] = useState('')
  const q = useDebounced(search.trim(), 300)
  const [qty, setQty] = useState<Record<string, string>>({})
  // Ticks stay while the search and the page change.
  const [ticked, setTicked] = useState<Map<string, SupplierProduct>>(new Map())
  const [suggested, setSuggested] = useState<SupplierProduct[]>([])
  const list = usePagedList<SupplierProduct>({
    key: q,
    fetchPage: async (page, signal) => {
      const r = await fetchJson<{ rows: SupplierProduct[]; total: number; days: number }>(
        `${api}?${new URLSearchParams({ page: String(page), limit: String(EMBEDDED_PAGE_SIZE), q })}`,
        signal
      )
      onDays(r.days)
      return r
    },
  })
  useEffect(() => {
    const ctl = new AbortController()
    fetchJson<{ rows: SupplierProduct[] }>(`${api}?suggested=1`, ctl.signal)
      .then(j => setSuggested(j.rows ?? []))
      .catch(() => {}) // the list says it when the products can't be loaded
    return () => ctl.abort()
  }, [api])

  const onOrder = (r: SupplierProduct) => onPo.has(rowKey(r))
  const free = list.rows.filter(r => !onOrder(r))
  const chosen = [...ticked.values()].filter(r => !onOrder(r))
  const due = suggested.filter(r => !onOrder(r))

  function tick(rows: SupplierProduct[], on: boolean) {
    setTicked(prev => {
      const next = new Map(prev)
      for (const r of rows) {
        if (on) next.set(rowKey(r), r)
        else next.delete(rowKey(r))
      }
      return next
    })
  }
  const qtyOf = (r: SupplierProduct) => {
    const n = parseFloat(qty[rowKey(r)] ?? '')
    return n > 0 ? n : defaultQty(r)
  }
  function add(rows: SupplierProduct[]) {
    onAdd(rows.map(r => ({ row: r, qty: qtyOf(r) })))
    tick(rows, false)
  }

  const baseUnit = (r: SupplierProduct) =>
    !r.sell_unit_dimension || r.sell_unit_dimension === 'count' ? t('purchaseOrders.unit.pc') : r.sell_unit_label || t('purchaseOrders.unit.units')
  const orderUnit = (r: SupplierProduct) => r.purchase_unit || baseUnit(r)

  const cols: DataCol<SupplierProduct>[] = [
    {
      key: 'tick',
      label: (
        <input
          type="checkbox"
          className={check}
          aria-label={tk('table.selectAll')}
          title={tk('table.selectAll')}
          disabled={!free.length}
          checked={free.length > 0 && free.every(r => ticked.has(rowKey(r)))}
          onChange={e => tick(free, e.target.checked)}
        />
      ),
      render: r => (
        <input type="checkbox" className={check} aria-label={tk('table.selectRow')} disabled={onOrder(r)} checked={onOrder(r) || ticked.has(rowKey(r))} onChange={e => tick([r], e.target.checked)} />
      ),
    },
    { key: 'product', label: t('purchaseOrders.supplierProducts.colProduct'), wrap: true, render: r => <ProductCell p={r} /> },
    {
      key: 'price',
      label: t('purchaseOrders.supplierProducts.colPrice'),
      num: true,
      render: r => (
        <div className="tabular-nums">
          {r.unit_cost > 0 ? (
            <div className="text-foreground">
              {fmt.money(r.unit_cost, { fractionDigits: 2 })}
              <span className="ms-1 text-xs text-foreground-muted">{t('purchaseOrders.supplierProducts.perUnit', { unit: baseUnit(r) })}</span>
            </div>
          ) : (
            <div className="text-xs text-foreground-muted">{t('suppliers.products.noPrice')}</div>
          )}
          <div className="text-xs text-foreground-muted">
            {[
              india && r.unit_cost > 0 && (r.gst_inclusive ? t('purchaseOrders.supplierProducts.inclGst') : t('purchaseOrders.supplierProducts.exclGst')),
              r.purchase_unit && t('purchaseOrders.supplierProducts.pack', { unit: r.purchase_unit, qty: fmt.number(r.purchase_unit_factor), base: baseUnit(r) }),
            ].filter(Boolean).join(' · ')}
          </div>
          {r.last_bought_on && <div className="text-xs text-foreground-muted">{t('purchaseOrders.supplierProducts.lastBought', { date: fmt.date(r.last_bought_on) })}</div>}
        </div>
      ),
    },
    {
      key: 'stock',
      label: t('purchaseOrders.supplierProducts.colStock'),
      num: true,
      render: r => (
        <div className="tabular-nums">
          <div className={r.stock <= 0 ? 'text-red-600 dark:text-red-400' : 'text-foreground'}>{fmt.number(r.stock)}</div>
          {r.inbound > 0 && <div className="text-xs text-foreground-muted">{t('purchaseOrders.supplierProducts.onOrder', { qty: fmt.number(r.inbound) })}</div>}
        </div>
      ),
    },
    {
      key: 'sold',
      label: t('purchaseOrders.supplierProducts.colSold', { days }),
      num: true,
      hideBelow: 'md',
      render: r => <span className="tabular-nums">{fmt.number(r.sold)}</span>,
    },
    {
      key: 'suggested',
      label: t('purchaseOrders.supplierProducts.colSuggested'),
      num: true,
      render: r =>
        r.suggested_qty ? (
          <span title={r.days_of_cover != null ? t('purchaseOrders.supplierProducts.cover', { days: fmt.number(r.days_of_cover) }) : undefined}>
            <Badge tone="amber">{`${fmt.number(r.suggested_qty)} ${orderUnit(r)}`}</Badge>
          </span>
        ) : (
          <span className="text-foreground-muted">-</span>
        ),
    },
    {
      key: 'qty',
      label: t('purchaseOrders.supplierProducts.colQty'),
      render: r => (
        <div className="flex items-center justify-end gap-1.5">
          {onOrder(r) ? (
            <Badge tone="green">{t('purchaseOrders.supplierProducts.added')}</Badge>
          ) : (
            <>
              <NumberInput
                min="1"
                step="1"
                aria-label={t('purchaseOrders.supplierProducts.qtyFor', { product: r.product_name })}
                value={qty[rowKey(r)] ?? String(defaultQty(r))}
                onChange={e => setQty(prev => ({ ...prev, [rowKey(r)]: e.target.value }))}
                className="w-20 text-end"
              />
              <span className="w-10 truncate text-xs text-foreground-muted" title={orderUnit(r)}>{orderUnit(r)}</span>
              <button
                type="button"
                onClick={() => add([r])}
                aria-label={t('purchaseOrders.supplierProducts.addOne', { product: r.product_name })}
                title={t('purchaseOrders.supplierProducts.add')}
                className="control-sm border border-transparent bg-accent-500 text-white hover:bg-accent-600"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 px-4 md:px-5">
        <ListSearch value={search} onChange={setSearch} placeholder={t('purchaseOrders.supplierProducts.search')} />
        {due.length > 0 && (
          <button type="button" onClick={() => add(due)} className="control-md border border-border-default bg-surface font-semibold text-foreground hover:bg-surface-secondary">
            <ListPlus className="h-4 w-4" aria-hidden />
            {t('purchaseOrders.supplierProducts.addSuggested', { count: due.length })}
          </button>
        )}
        <button
          type="button"
          disabled={!chosen.length}
          onClick={() => add(chosen)}
          className="control-md border border-transparent bg-accent-500 font-semibold text-white hover:bg-accent-600 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" aria-hidden />
          {t('purchaseOrders.supplierProducts.addSelected', { count: chosen.length })}
        </button>
      </div>
      <DataTable
        bare
        rows={list.rows}
        cols={cols}
        rowKey={rowKey}
        pager={list.pager}
        noun={t('suppliers.products.noun')}
        loading={list.loading}
        error={list.error && t('purchaseOrders.supplierProducts.loadFailed')}
        empty={
          q
            ? { bare: true, title: t('purchaseOrders.supplierProducts.noMatch') }
            : {
                bare: true,
                title: t('purchaseOrders.supplierProducts.empty'),
                body: t('purchaseOrders.supplierProducts.emptyHint'),
                action: { label: t('purchaseOrders.supplierProducts.openCatalogue'), href: productsHref(supplierId) },
              }
        }
      />
    </div>
  )
}
