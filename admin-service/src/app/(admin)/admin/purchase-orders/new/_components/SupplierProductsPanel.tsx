'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronDown, ChevronUp, ListPlus, Plus } from 'lucide-react'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { Card } from '@/components/admin/kit/layout'
import { Badge } from '@/components/admin/kit/core'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import { NumberInput } from '@/components/admin/kit/form'
import { ap } from '@/lib/shared/admin-path'
import { poLeafKey } from '@/lib/purchasing/prefill'
import type { CatalogueRow } from '@/lib/purchasing/supplier-catalogue'
import Ltr from '@/components/ui/Ltr'

export type CataloguePick = { row: CatalogueRow; qty: number }

const rowKey = (r: CatalogueRow) => poLeafKey(r.product_id, r.line_variant_id, r.sub_variant_id)
const defaultQty = (r: CatalogueRow) => Math.max(1, r.suggested_qty || r.moq || 1)

/** The chosen supplier's catalogue beside the PO lines: stock, stock on order and recent sales per product,
 *  with the reorder suggestion; a product goes onto the PO at the supplier's price. */
export default function SupplierProductsPanel({
  supplierId,
  supplierName,
  onPo,
  onAdd,
}: {
  supplierId: string
  supplierName: string
  /** Leaf keys (poLeafKey) already on the PO. */
  onPo: Set<string>
  onAdd: (picks: CataloguePick[]) => void
}) {
  const t = useTranslations('admin.commerce')
  const fmt = useStoreFormatters()
  const india = useStoreIsIndia()
  const [rows, setRows] = useState<CatalogueRow[]>([])
  const [days, setDays] = useState(30)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [qty, setQty] = useState<Record<string, string>>({})
  const [open, setOpen] = useState(true)

  useEffect(() => {
    const ctl = new AbortController()
    setLoading(true)
    setError(null)
    setQty({})
    fetch(`/api/admin/suppliers/${supplierId}/catalogue`, { credentials: 'include', signal: ctl.signal })
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || t('purchaseOrders.supplierProducts.loadFailed'))
        setRows(j.rows || [])
        setDays(j.days || 30)
      })
      .catch(e => {
        if (e?.name === 'AbortError') return
        setRows([])
        setError(e?.message || t('purchaseOrders.supplierProducts.loadFailed'))
      })
      .finally(() => !ctl.signal.aborted && setLoading(false))
    return () => ctl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supplierId])

  const qtyOf = (r: CatalogueRow) => {
    const n = parseFloat(qty[rowKey(r)] ?? '')
    return n > 0 ? n : defaultQty(r)
  }
  const pick = (list: CatalogueRow[]) => {
    const fresh = list.filter(r => !onPo.has(rowKey(r)))
    if (fresh.length) onAdd(fresh.map(r => ({ row: r, qty: qtyOf(r) })))
  }
  const suggested = useMemo(() => rows.filter(r => r.live && r.suggested_qty && !onPo.has(rowKey(r))), [rows, onPo])
  const baseUnit = (r: CatalogueRow) =>
    !r.sell_unit_dimension || r.sell_unit_dimension === 'count' ? t('purchaseOrders.unit.pc') : r.sell_unit_label || t('purchaseOrders.unit.units')
  const orderUnit = (r: CatalogueRow) => r.purchase_unit || baseUnit(r)

  const cols: DataCol<CatalogueRow>[] = [
    {
      key: 'product',
      label: t('purchaseOrders.supplierProducts.colProduct'),
      sort: r => r.product_name,
      wrap: true,
      render: r => (
        <div className="min-w-0">
          <div className="font-medium text-foreground">
            {r.product_name}
            {!r.live && <span className="ms-1.5 align-middle"><Badge tone="muted">{t('purchaseOrders.supplierProducts.inactive')}</Badge></span>}
          </div>
          {(r.variant_name || r.sub_variant_name) && (
            <div className="text-xs text-foreground-secondary">{[r.variant_name, r.sub_variant_name].filter(Boolean).join(' / ')}</div>
          )}
          <div className="text-xs text-foreground-muted">
            {r.sku && <span className="font-mono"><Ltr>{r.sku}</Ltr></span>}
            {r.supplier_sku && (
              <span className={r.sku ? 'ms-2' : ''}>{t('purchaseOrders.supplierProducts.supplierCode', { code: r.supplier_sku })}</span>
            )}
          </div>
        </div>
      ),
    },
    {
      key: 'price',
      label: t('purchaseOrders.supplierProducts.colPrice'),
      num: true,
      sort: r => r.unit_cost,
      render: r => (
        <div className="tabular-nums">
          <div className="text-foreground">
            {fmt.money(r.unit_cost, { fractionDigits: 2 })}
            <span className="ms-1 text-xs text-foreground-muted">{t('purchaseOrders.supplierProducts.perUnit', { unit: baseUnit(r) })}</span>
          </div>
          <div className="text-xs text-foreground-muted">
            {[
              india && (r.gst_inclusive ? t('purchaseOrders.supplierProducts.inclGst') : t('purchaseOrders.supplierProducts.exclGst')),
              r.purchase_unit && t('purchaseOrders.supplierProducts.pack', { unit: r.purchase_unit, qty: fmt.number(r.purchase_unit_factor), base: baseUnit(r) }),
            ].filter(Boolean).join(' · ')}
          </div>
        </div>
      ),
    },
    {
      key: 'stock',
      label: t('purchaseOrders.supplierProducts.colStock'),
      num: true,
      sort: r => r.stock,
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
      sort: r => r.sold,
      render: r => <span className="tabular-nums">{fmt.number(r.sold)}</span>,
    },
    {
      key: 'suggested',
      label: t('purchaseOrders.supplierProducts.colSuggested'),
      num: true,
      sort: r => r.suggested_qty ?? -1,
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
      render: r => {
        const added = onPo.has(rowKey(r))
        return (
          <div className="flex items-center justify-end gap-1.5">
            {added ? (
              <Badge tone="green">{t('purchaseOrders.supplierProducts.added')}</Badge>
            ) : (
              <>
                <NumberInput
                  min="1"
                  step="1"
                  aria-label={t('purchaseOrders.supplierProducts.qtyFor', { product: r.product_name })}
                  value={qty[rowKey(r)] ?? String(defaultQty(r))}
                  onChange={e => setQty(q => ({ ...q, [rowKey(r)]: e.target.value }))}
                  className="w-20 text-end"
                />
                <span className="w-10 truncate text-xs text-foreground-muted" title={orderUnit(r)}>{orderUnit(r)}</span>
                <button
                  type="button"
                  onClick={() => pick([r])}
                  aria-label={t('purchaseOrders.supplierProducts.addOne', { product: r.product_name })}
                  title={t('purchaseOrders.supplierProducts.add')}
                  className="control-sm border border-transparent bg-accent-500 text-white hover:bg-accent-600"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        )
      },
    },
  ]

  const toggle = (
    <button
      type="button"
      onClick={() => setOpen(o => !o)}
      aria-expanded={open}
      aria-label={open ? t('purchaseOrders.supplierProducts.hide') : t('purchaseOrders.supplierProducts.show')}
      title={open ? t('purchaseOrders.supplierProducts.hide') : t('purchaseOrders.supplierProducts.show')}
      className="control-sm border border-border-default text-foreground-secondary hover:bg-surface-secondary"
    >
      {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
    </button>
  )

  // Enter in the search or a quantity must not submit the PO form around the panel.
  return (
    <div onKeyDown={e => e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT' && e.preventDefault()}>
      <Card
        flush
        title={t('purchaseOrders.supplierProducts.title', { supplier: supplierName })}
        hint={open ? t('purchaseOrders.supplierProducts.hint', { days }) : undefined}
        action={toggle}
      >
        {open && (
          <DataTable
            bare
            paged
            autoCards
            sortNs="sp"
            rows={rows}
            cols={cols}
            rowKey={rowKey}
            loading={loading}
            error={error}
            search={{
              placeholder: t('purchaseOrders.supplierProducts.search'),
              match: r => [r.product_name, r.variant_name, r.sub_variant_name, r.sku, r.supplier_sku].filter(Boolean).join(' '),
            }}
            selectable
            bulkActions={[{ key: 'add', label: t('purchaseOrders.supplierProducts.addSelected'), icon: <Plus className="h-3.5 w-3.5" />, onRun: pick }]}
            toolbar={
              suggested.length > 0 ? (
                <button
                  type="button"
                  onClick={() => pick(suggested)}
                  className="control-sm border border-border-default bg-surface text-xs font-semibold text-foreground hover:bg-surface-secondary"
                >
                  <ListPlus className="h-3.5 w-3.5" />
                  {t('purchaseOrders.supplierProducts.addSuggested', { count: suggested.length })}
                </button>
              ) : undefined
            }
            // Every catalogue row stays listed, so an empty table with rows loaded is the search finding nothing.
            empty={
              rows.length
                ? { bare: true, title: t('purchaseOrders.supplierProducts.noMatch') }
                : {
                    bare: true,
                    title: t('purchaseOrders.supplierProducts.empty'),
                    body: t('purchaseOrders.supplierProducts.emptyHint'),
                    action: { label: t('purchaseOrders.supplierProducts.openCatalogue'), href: ap(`/admin/suppliers/${supplierId}?tab=products`) },
                  }
            }
          />
        )}
      </Card>
    </div>
  )
}
