'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Download, History, Plus, Upload } from 'lucide-react'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { ProductLink } from '@/components/admin/product-preview/ProductPreview'
import RowActions from '@/components/admin/RowActions'
import { Card } from '@/components/admin/kit/layout'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import { useActionToast } from '@/components/admin/kit/toast'
import CatalogueLinkDialog, { type CatalogueLink } from './CatalogueLinkDialog'
import CatalogueImportDialog from './CatalogueImportDialog'
import CatalogueHistoryDialog from './CatalogueHistoryDialog'
import Ltr from '@/components/ui/Ltr'

const muted = 'text-foreground-secondary'

/** The products this supplier supplies, at their price and terms: add, edit, set preferred, remove,
 *  see a line's price history, and move the whole list in and out as CSV. */
export default function SupplierCatalogue({
  supplierId,
  rows,
  canWrite,
  onChanged,
}: {
  supplierId: string
  rows: CatalogueLink[]
  canWrite: boolean
  onChanged: () => void
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const fmt = useStoreFormatters()
  const india = useStoreIsIndia()
  const toast = useActionToast()
  const [editing, setEditing] = useState<CatalogueLink | null>(null)
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const [history, setHistory] = useState<CatalogueLink | null>(null)

  const money = (v: unknown) => <span className="font-semibold text-foreground">{fmt.money(Number(v) || 0, { fractionDigits: 2 })}</span>
  const num = (v: unknown) => (v == null || v === '' ? '—' : fmt.number(Number(v)))

  async function remove(r: CatalogueLink) {
    try {
      const res = await fetch(`/api/admin/suppliers/${supplierId}/catalogue/${r.id}`, { method: 'DELETE', credentials: 'include' })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || t('suppliers.catalogue.removeFailed'))
      toast.success(t('suppliers.catalogue.removed'))
      onChanged()
    } catch (e: any) {
      toast.error(e?.message || t('suppliers.catalogue.removeFailed'))
    }
  }

  async function prefer(r: CatalogueLink) {
    try {
      const res = await fetch(`/api/admin/suppliers/${supplierId}/catalogue/${r.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ is_preferred: !r.is_preferred }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || t('suppliers.catalogue.saveFailed'))
      onChanged()
    } catch (e: any) {
      toast.error(e?.message || t('suppliers.catalogue.saveFailed'))
    }
  }

  const cols: DataCol<CatalogueLink>[] = [
    {
      key: 'product',
      label: t('suppliers.detail.cols.product'),
      sort: r => String(r.product_name ?? ''),
      wrap: true,
      render: r => (
        <div className="min-w-0">
          <ProductLink productId={r.product_id} name={r.product_name} sku={r.sku} className="font-medium text-accent-500 hover:underline">
            {r.product_name}
          </ProductLink>
          {(r.sku || r.supplier_sku) && (
            <div className="text-xs text-foreground-muted">
              {r.sku && <span className="font-mono"><Ltr>{r.sku}</Ltr></span>}
              {r.supplier_sku && <span className={r.sku ? 'ms-2' : ''}>{t('suppliers.catalogue.supplierCodeShort', { code: r.supplier_sku })}</span>}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'variant',
      label: t('suppliers.detail.cols.variantSub'),
      sort: r => String(r.sub_variant_name || r.variant_name || ''),
      render: r => <span className={muted}>{[r.variant_name, r.sub_variant_name].filter(Boolean).join(' / ') || '—'}</span>,
    },
    {
      key: 'cost',
      label: t('suppliers.detail.cols.buyPrice'),
      num: true,
      sort: r => Number(r.unit_cost) || 0,
      render: r => (
        <div>
          {Number(r.unit_cost) > 0 ? money(r.unit_cost) : <span className="text-foreground-muted">{t('suppliers.products.noPrice')}</span>}
          {Number(r.list_price) > 0 && (
            <div className="text-xs text-foreground-muted">
              {t('productSuppliers.listLess', { price: fmt.money(Number(r.list_price), { fractionDigits: 2 }), discount: fmt.number(Number(r.discount_pct) || 0) })}
            </div>
          )}
          <div className="text-xs text-foreground-muted">
            {[
              india && (r.gst_inclusive ? t('suppliers.catalogue.inclGst') : t('suppliers.catalogue.exGst')),
              r.purchase_unit && t('suppliers.catalogue.pack', { unit: r.purchase_unit, qty: num(r.purchase_unit_factor) }),
            ].filter(Boolean).join(' · ')}
          </div>
        </div>
      ),
    },
    {
      key: 'pref',
      label: t('suppliers.detail.cols.preferred'),
      sort: r => (r.is_preferred ? 0 : 1),
      render: r =>
        canWrite ? (
          <button
            type="button"
            onClick={() => prefer(r)}
            aria-pressed={r.is_preferred}
            title={r.is_preferred ? t('suppliers.catalogue.unprefer') : t('suppliers.catalogue.prefer')}
            className={r.is_preferred ? 'text-amber-500' : 'text-foreground-muted hover:text-amber-500'}
          >
            {r.is_preferred ? '★' : '☆'}
          </button>
        ) : (
          <span className={muted}>{r.is_preferred ? '★' : '—'}</span>
        ),
    },
    { key: 'moq', label: 'MOQ', num: true, hideBelow: 'md', sort: r => Number(r.moq ?? 0), render: r => <span className={muted}>{num(r.moq)}</span> },
    { key: 'lead', label: t('suppliers.detail.cols.leadDays'), num: true, hideBelow: 'md', sort: r => Number(r.lead_time_days ?? 0), render: r => <span className={muted}>{num(r.lead_time_days)}</span> },
    { key: 'stock', label: t('suppliers.catalogue.stock'), num: true, hideBelow: 'lg', sort: r => Number(r.stock ?? 0), render: r => <span className={muted}>{num(r.stock)}</span> },
  ]

  return (
    <>
      <Card
        flush
        title={t('suppliers.detail.linked')}
        hint={t('suppliers.catalogue.hint')}
        action={
          <RowActions
            size="md"
            actions={[
              { key: 'export', label: t('suppliers.catalogue.export'), icon: Download, href: `/api/admin/suppliers/${supplierId}/catalogue?format=csv`, download: true },
              { key: 'import', label: t('suppliers.catalogue.import.title'), icon: Upload, onSelect: () => setImporting(true), scope: 'inventory:write' },
              { key: 'add', label: t('suppliers.catalogue.addTitle'), icon: Plus, variant: 'accent', onSelect: () => setAdding(true), scope: 'inventory:write' },
            ]}
          />
        }
      >
        <DataTable
          autoCards
          sortNs="linked"
          paged
          bare
          rows={rows}
          cols={cols}
          rowKey={r => String(r.id ?? `${r.product_id}-${r.variant_id || ''}-${r.sub_variant_id || ''}`)}
          search={{
            placeholder: t('suppliers.catalogue.search'),
            match: r => [r.product_name, r.variant_name, r.sub_variant_name, r.sku, r.supplier_sku].filter(Boolean).join(' '),
          }}
          rowActions={r => [
            { key: 'history', label: t('suppliers.catalogue.history.title'), icon: History, onSelect: () => setHistory(r) },
            { key: 'edit', kind: 'edit', onSelect: () => setEditing(r), scope: 'inventory:write' },
            {
              key: 'delete',
              kind: 'delete',
              label: tc('actions.remove'),
              scope: 'inventory:write',
              confirm: {
                title: t('suppliers.catalogue.removeTitle'),
                message: t('suppliers.catalogue.removeMessage', { product: r.product_name }),
                confirmLabel: tc('actions.remove'),
                variant: 'danger',
              },
              onSelect: () => remove(r),
            },
          ]}
          empty={t('suppliers.detail.emptyLinked')}
        />
      </Card>
      <CatalogueLinkDialog
        supplierId={supplierId}
        link={editing}
        open={adding || !!editing}
        onClose={() => {
          setAdding(false)
          setEditing(null)
        }}
        onSaved={onChanged}
      />
      <CatalogueImportDialog supplierId={supplierId} open={importing} onClose={() => setImporting(false)} onDone={onChanged} />
      <CatalogueHistoryDialog supplierId={supplierId} link={history} onClose={() => setHistory(null)} />
    </>
  )
}
