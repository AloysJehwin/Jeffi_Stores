'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Plus } from 'lucide-react'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { Badge, TabAction } from '@/components/admin/kit/core'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import { fetchJson } from '@/components/admin/kit/infinite'
import { EMBEDDED_PAGE_SIZE, usePagedList } from '@/components/admin/kit/pager'
import type { Tone } from '@/components/admin/kit/tones'
import { useActionToast } from '@/components/admin/kit/toast'
import { poLeafKey } from '@/lib/purchasing/prefill'
import type { ProductOrigin, SupplierProduct } from '@/lib/purchasing/supplier-products'
import { useDebounced } from '@admin/app/(admin)/admin/tasks/_components/board/use-debounced'
import { ListSearch, ProductCell } from '../../_components/SupplierProductParts'
import AddProductsDialog from './AddProductsDialog'

const ORIGIN_TONE: Record<ProductOrigin, Tone> = { bought: 'green', ordered: 'blue', added: 'muted', price_list: 'amber' }
const muted = 'text-xs text-foreground-muted'

/** The supplier's own products, ready for their next purchase order: what was bought from them by itself, the rest added
 *  here. A change counts at once, outside the supplier's draft. */
export default function SupplierProductsTab({ supplierId, canWrite, onCount }: {
  supplierId: string
  canWrite: boolean
  /** How many products came or went. */
  onCount: (change: number) => void
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const fmt = useStoreFormatters()
  const india = useStoreIsIndia()
  const toast = useActionToast()
  const api = `/api/admin/suppliers/${supplierId}/products`
  const [search, setSearch] = useState('')
  const q = useDebounced(search.trim(), 300)
  const [adding, setAdding] = useState(false)
  const list = usePagedList<SupplierProduct>({
    key: `${supplierId}|${q}`,
    fetchPage: (page, signal) => fetchJson(`${api}?${new URLSearchParams({ page: String(page), limit: String(EMBEDDED_PAGE_SIZE), q })}`, signal),
  })

  async function remove(p: SupplierProduct) {
    const leaf = new URLSearchParams({ product_id: p.product_id })
    if (p.sub_variant_id) leaf.set('sub_variant_id', p.sub_variant_id)
    else if (p.variant_id) leaf.set('variant_id', p.variant_id)
    try {
      await fetchJson(`${api}?${leaf}`, undefined, { method: 'DELETE' })
      toast.success(t('suppliers.products.removed'))
      onCount(-1)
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
      <DataTable
        autoCards
        rows={list.rows}
        cols={cols}
        rowKey={p => poLeafKey(p.product_id, p.variant_id, p.sub_variant_id)}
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
          onAdded={added => {
            setAdding(false)
            onCount(added)
            list.reload()
          }}
        />
      )}
    </div>
  )
}
