'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import CopySku from '@/components/ui/CopySku'
import Ltr from '@/components/ui/Ltr'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import { fetchJson } from '@/components/admin/kit/infinite'
import { EMBEDDED_PAGE_SIZE, usePagedList } from '@/components/admin/kit/pager'
import { poLeafKey } from '@/lib/purchasing/prefill'
import { useDebounced } from '@admin/app/(admin)/admin/tasks/_components/board/use-debounced'
import { ListSearch } from '@admin/app/(admin)/admin/suppliers/_components/SupplierProductParts'

export type PickerProduct = {
  product_id: string
  variant_id: string | null
  sub_variant_id: string | null
  name: string
  variant_name: string | null
  sku: string
  base_price: number | null
  gst_percentage: number | null
  hsn_code: string | null
  mrp: number | null
  sell_unit_label: string | null
  sell_unit_dimension: string | null
}

/** One category's products, a page at a time, to pick one for a line of the PO. */
export default function CategoryProductPicker({ categoryId, onPick }: { categoryId: string; onPick: (p: PickerProduct) => void }) {
  const t = useTranslations('admin.commerce')
  const fmt = useStoreFormatters()
  const [search, setSearch] = useState('')
  const q = useDebounced(search.trim(), 300)
  const list = usePagedList<PickerProduct>({
    key: `${categoryId}|${q}`,
    fetchPage: async (page, signal) => {
      const params = new URLSearchParams({ category_id: categoryId, limit: String(EMBEDDED_PAGE_SIZE), offset: String((page - 1) * EMBEDDED_PAGE_SIZE) })
      if (q) params.set('q', q)
      const r = await fetchJson<{ products: PickerProduct[]; hasMore: boolean }>(`/api/admin/labels/products?${params}`, signal)
      return { rows: r.products, hasMore: r.hasMore }
    },
  })

  const cols: DataCol<PickerProduct>[] = [
    {
      key: 'product',
      label: t('purchaseOrders.form.productVariant'),
      wrap: true,
      render: p => (
        <>
          <div className="font-medium text-foreground">{p.name}</div>
          {p.variant_name && <div className="text-xs text-foreground-secondary">{p.variant_name}</div>}
        </>
      ),
    },
    {
      key: 'sku',
      // i18n-ignore
      label: 'SKU',
      render: p => (
        <span className="inline-flex items-center gap-1 font-mono text-xs text-foreground-muted">
          <Ltr>{p.sku}</Ltr>
          <CopySku sku={p.sku} />
        </span>
      ),
    },
    {
      key: 'price',
      label: t('purchaseOrders.form.price'),
      num: true,
      render: p => <span className="font-medium text-foreground">{p.base_price != null ? fmt.money(Number(p.base_price)) : '—'}</span>,
    },
  ]

  return (
    <div className="min-h-[28rem] space-y-3">
      <div className="flex">
        <ListSearch autoFocus value={search} onChange={setSearch} placeholder={t('purchaseOrders.form.filterPlaceholder')} />
      </div>
      <DataTable
        rows={list.rows}
        cols={cols}
        rowKey={p => poLeafKey(p.product_id, p.variant_id, p.sub_variant_id)}
        onRowClick={onPick}
        pager={list.pager}
        loading={list.loading}
        error={list.error}
        empty={t('purchaseOrders.form.noProducts')}
      />
    </div>
  )
}
