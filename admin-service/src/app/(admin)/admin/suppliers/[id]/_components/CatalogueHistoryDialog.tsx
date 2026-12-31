'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { Dialog } from '@/components/admin/kit/dialog'
import { Badge } from '@/components/admin/kit/core'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import { ap } from '@/lib/shared/admin-path'
import type { CatalogueLink } from './CatalogueLinkDialog'

type Price = { id: string; unit_cost: string; list_price: string | null; discount_pct: string | null; gst_inclusive: boolean; effective_date: string | null; is_active: boolean; notes: string | null; purchase_unit: string | null; purchase_unit_factor: string | null }
type Purchase = { po_id: string; po_number: string; order_date: string | null; status: string; quantity: string; unit_cost: string; purchase_unit: string | null; purchase_unit_factor: string | null }

/** A catalogue line's prices over time with this supplier, and its last purchase orders from them. */
export default function CatalogueHistoryDialog({ supplierId, link, onClose }: { supplierId: string; link: CatalogueLink | null; onClose: () => void }) {
  const t = useTranslations('admin.commerce')
  const fmt = useStoreFormatters()
  const india = useStoreIsIndia()
  // effective_date and order_date are DATE columns: India's zone keeps their day in any store.
  const day = createFormatters(useLocale())
  const [data, setData] = useState<{ prices: Price[]; purchases: Purchase[] } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!link) return
    const ctl = new AbortController()
    setData(null)
    setError(null)
    fetch(`/api/admin/suppliers/${supplierId}/catalogue/${link.id}`, { credentials: 'include', signal: ctl.signal })
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || t('suppliers.catalogue.history.failed'))
        setData({ prices: j.prices || [], purchases: j.purchases || [] })
      })
      .catch(e => e?.name !== 'AbortError' && setError(e?.message || t('suppliers.catalogue.history.failed')))
    return () => ctl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link?.id, supplierId])

  const date = (v: string | null) => (v ? day.date(v) || '-' : '-')
  const price = (v: string) => fmt.money(Number(v) || 0, { fractionDigits: 2 })
  const priceCols: DataCol<Price>[] = [
    { key: 'date', label: t('suppliers.catalogue.history.from'), sortType: 'date', sort: p => p.effective_date || '', render: p => <span className="whitespace-nowrap">{date(p.effective_date)}</span> },
    {
      key: 'price',
      label: t('suppliers.catalogue.fields.unitCost'),
      num: true,
      sort: p => Number(p.unit_cost),
      render: p => (
        <span className="tabular-nums">
          {price(p.unit_cost)}
          {india && <span className="ms-1 text-xs text-foreground-muted">{p.gst_inclusive ? t('suppliers.catalogue.inclGst') : t('suppliers.catalogue.exGst')}</span>}
          {Number(p.list_price) > 0 && <span className="block text-xs text-foreground-muted">{t('productSuppliers.listLess', { price: price(p.list_price!), discount: fmt.number(Number(p.discount_pct) || 0) })}</span>}
        </span>
      ),
    },
    {
      key: 'state',
      label: '',
      render: p => (p.is_active ? <Badge tone="green">{t('suppliers.catalogue.history.current')}</Badge> : null),
    },
    { key: 'notes', label: t('suppliers.catalogue.fields.notes'), wrap: true, hideBelow: 'md', render: p => <span className="text-xs text-foreground-muted">{p.notes || ''}</span> },
  ]
  const poCols: DataCol<Purchase>[] = [
    {
      key: 'po',
      label: t('suppliers.detail.cols.po'),
      sort: p => p.po_number,
      render: p => (
        <Link href={ap(`/admin/purchase-orders?tab=orders&po=${p.po_number}`)} className="font-mono font-medium text-accent-500 hover:underline">
          {p.po_number}
        </Link>
      ),
    },
    { key: 'date', label: t('suppliers.detail.cols.date'), sortType: 'date', sort: p => p.order_date || '', render: p => <span className="whitespace-nowrap">{date(p.order_date)}</span> },
    {
      key: 'qty',
      label: t('suppliers.catalogue.history.qty'),
      num: true,
      sort: p => Number(p.quantity),
      render: p => {
        const factor = Number(p.purchase_unit_factor) || 1
        return (
          <span className="tabular-nums">
            {p.purchase_unit ? `${fmt.number(Number(p.quantity) / factor)} ${p.purchase_unit}` : fmt.number(Number(p.quantity))}
          </span>
        )
      },
    },
    { key: 'cost', label: t('suppliers.catalogue.history.unitCost'), num: true, sort: p => Number(p.unit_cost), render: p => <span className="tabular-nums">{price(p.unit_cost)}</span> },
  ]

  return (
    <Dialog
      open={!!link}
      onClose={onClose}
      size="lg"
      title={t('suppliers.catalogue.history.title')}
      description={link ? [link.product_name, link.variant_name, link.sub_variant_name].filter(Boolean).join(' / ') : undefined}
    >
      {error ? (
        <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
      ) : (
        <div className="space-y-5 max-md:space-y-4">
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-secondary">{t('suppliers.catalogue.history.prices')}</h3>
            <DataTable bare paged sortNs="hp" rows={data?.prices || []} cols={priceCols} rowKey={p => p.id} loading={!data} empty={t('suppliers.catalogue.history.noPrices')} />
          </section>
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-secondary">{t('suppliers.catalogue.history.purchases')}</h3>
            <DataTable bare paged sortNs="hpo" rows={data?.purchases || []} cols={poCols} rowKey={p => `${p.po_id}-${p.order_date}-${p.quantity}`} loading={!data} empty={t('suppliers.catalogue.history.noPurchases')} />
          </section>
        </div>
      )}
    </Dialog>
  )
}
