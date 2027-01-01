'use client'

import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import CopySku from '@/components/ui/CopySku'
import { Pager, usePagedRows } from '@/components/admin/kit'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import { badgeCls } from '@/components/admin/kit/tones'
import { CollapsibleCard } from './CollapsibleCard'
import { useSupplierDetails } from './hooks'
import Ltr from '@/components/ui/Ltr'

const NIL = '00000000-0000-0000-0000-000000000000'
const PO_PAGE_SIZE = 5
const supplierHref = (id: string) => `/admin/suppliers/${id}/view`

function Heading({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">{children}</p>
      {action}
    </div>
  )
}

const Note = ({ children }: { children: React.ReactNode }) => <p className="text-xs italic text-foreground-muted">{children}</p>

function PrimarySupplier({ s }: { s: any }) {
  const t = useTranslations('admin.commerce')
  if (!s) return <Note>{t('products.view.suppliers.noPrimary')}</Note>
  return (
    <div className="space-y-1.5 rounded-lg border border-border-default bg-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href={supplierHref(s.id)} className="text-sm font-semibold text-accent-600 hover:underline">
          {s.name}
        </Link>
        {s.gstin && <span className="font-mono text-xs text-foreground-muted"><Ltr>{s.gstin}</Ltr></span>}
      </div>
      {s.contact_name && <p className="text-xs text-foreground-secondary">{s.contact_name}</p>}
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-foreground-muted">
        {s.phone && <span><Ltr>{s.phone}</Ltr></span>}
        {s.email && <span className="min-w-0 [overflow-wrap:anywhere]"><Ltr>{s.email}</Ltr></span>}
      </div>
    </div>
  )
}

// One group per leaf (product / variant / sub-variant), in the price-ascending order the API returns.
function groupByLeaf(rows: any[], t: ReturnType<typeof useTranslations>) {
  const groups = new Map<string, { label: string; rows: any[] }>()
  for (const row of rows) {
    const key = `${row.variant_id || NIL}:${row.sub_variant_id || NIL}`
    let g = groups.get(key)
    if (!g) {
      const label = row.sub_variant_id
        ? t('products.view.suppliers.subVariantLabel', { name: row.sub_variant_name || row.sub_variant_id })
        : row.variant_id
          ? t('products.view.suppliers.variantLabel', { name: row.variant_name || row.variant_id })
          : t('products.columns.product')
      g = { label, rows: [] }
      groups.set(key, g)
    }
    g.rows.push(row)
  }
  return Array.from(groups.entries())
}

function LeafSuppliers({ label, rows, best, lowest, last }: { label: string; rows: any[]; best?: string; lowest?: number | null; last?: { price: number; date: string } | null }) {
  const t = useTranslations('admin.commerce')
  // order_date is a DATE column: India's zone keeps its day in any store.
  const f = createFormatters(useLocale())
  const m = useStoreFormatters()
  return (
    <div className="space-y-2">
      <p className="mb-1 text-[11px] font-medium text-foreground-secondary">{label}</p>
      <div className="overflow-x-auto">
        <table className="table-stack w-full text-xs tabular-nums">
          <thead>
            <tr className="border-b border-border-default text-foreground-muted">
              <th className="pb-1.5 pe-3 text-start font-medium">{t('products.view.suppliers.supplier')}</th>
              <th className="pb-1.5 pe-3 text-end font-medium">{t('products.view.suppliers.buyPrice')}</th>
              <th className="pb-1.5 pe-3 text-center font-medium">{t('products.view.suppliers.preferred')}</th>
              <th className="pb-1.5 pe-3 text-end font-medium">MOQ</th>{/* i18n-ignore */}
              <th className="pb-1.5 text-end font-medium">{t('products.view.suppliers.leadDays')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-default">
            {rows.map((row: any) => {
              const isBest = row.supplier_id === best
              return (
                <tr key={row.id} className={isBest ? 'bg-accent-500/5' : 'transition-colors hover:bg-surface-secondary'}>
                  <td className="py-1.5 pe-3">
                    <Link href={supplierHref(row.supplier_id)} className="text-accent-600 hover:underline">
                      {row.supplier_name}
                    </Link>
                    {isBest && <span className="ms-2 text-[10px] font-semibold uppercase tracking-wide text-accent-500">{t('products.view.suppliers.best')}</span>}
                    {row.supplier_sku && <div className="text-xs text-foreground-muted">{t('products.view.suppliers.supplierCode', { code: row.supplier_sku })}</div>}
                  </td>
                  <td data-label={t('products.view.suppliers.buyPrice')} className="py-1.5 pe-3 text-end font-semibold text-foreground">{Number(row.unit_cost) > 0 ? m.money(Number(row.unit_cost)) : <span className="font-normal text-foreground-muted">{t('suppliers.products.noPrice')}</span>}
                    {Number(row.list_price) > 0 && <div className="text-xs font-normal text-foreground-muted">{t('productSuppliers.listLess', { price: m.money(Number(row.list_price)), discount: m.number(Number(row.discount_pct) || 0) })}</div>}
                  </td>
                  <td data-label={t('products.view.suppliers.preferred')} className="py-1.5 pe-3 text-center">{row.is_preferred ? '★' : '—'}</td>
                  <td data-label="MOQ" className="py-1.5 pe-3 text-end text-foreground-muted">{row.moq ?? '—'}</td>
                  <td data-label={t('products.view.suppliers.leadDays')} className="py-1.5 text-end text-foreground-muted">{row.lead_time_days ?? '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {(lowest != null || last) && (
        <div className="flex flex-wrap gap-2 pt-1">
          {lowest != null && (
            <div className="min-w-[130px] flex-1 rounded-lg border border-border-default bg-surface px-3 py-2">
              <p className="text-[10px] font-medium uppercase tracking-wide text-foreground-muted">{t('products.view.suppliers.lowestPaid')}</p>
              <p className="text-sm font-bold text-foreground">{m.money(lowest)}</p>
            </div>
          )}
          {last && (
            <div className="min-w-[130px] flex-1 rounded-lg border border-accent-500/30 bg-accent-500/5 px-3 py-2">
              <p className="text-[10px] font-medium uppercase tracking-wide text-accent-500">{t('products.view.suppliers.lastPrice')}</p>
              <p className="text-sm font-bold text-accent-500">{m.money(last.price)}</p>
              <p className="text-[10px] text-foreground-muted">{f.date(last.date)}</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** What the store makes itself: the whole product, or the options it is marked on. */
function MadeByUs({ made }: { made: { level: string; id: string; name: string | null }[] }) {
  const t = useTranslations('admin.commerce')
  const names = made.filter(m => m.level !== 'product' && m.name).map(m => m.name)
  return (
    <div className="space-y-1.5 rounded-lg border border-border-default bg-surface p-3">
      <span className={badgeCls('green')}>{t('productSuppliers.madeByUs')}</span>
      {!made.some(m => m.level === 'product') && <p className="text-sm text-foreground [overflow-wrap:anywhere]"><bdi>{names.join(', ')}</bdi></p>}
      <p className="text-xs text-foreground-muted">{t('productSuppliers.madeByUsHelp')}</p>
    </div>
  )
}

function PurchaseHistory({ rows }: { rows: any[] }) {
  const t = useTranslations('admin.commerce')
  // order_date is a DATE column: India's zone keeps its day in any store.
  const f = createFormatters(useLocale())
  const m = useStoreFormatters()
  const { shown, pager } = usePagedRows(rows, PO_PAGE_SIZE)
  if (rows.length === 0) return <Note>{t('products.view.suppliers.noHistory')}</Note>
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="table-stack w-full text-xs tabular-nums">
          <thead>
            <tr className="border-b border-border-default text-foreground-muted">
              <th className="pb-1.5 pe-3 text-start font-medium">{t('products.view.suppliers.poNumber')}</th>
              <th className="pb-1.5 pe-3 text-start font-medium">{t('products.view.suppliers.date')}</th>
              <th className="pb-1.5 pe-3 text-start font-medium">{t('products.view.suppliers.supplier')}</th>
              <th className="pb-1.5 pe-3 text-start font-medium">SKU</th>{/* i18n-ignore */}
              <th className="pb-1.5 pe-3 text-end font-medium">{t('products.view.suppliers.qty')}</th>
              <th className="pb-1.5 pe-3 text-end font-medium">{t('products.view.suppliers.unitCost')}</th>
              <th className="pb-1.5 text-end font-medium">{t('products.view.suppliers.total')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-default">
            {shown.map((row: any, idx: number) => (
              <tr key={`${row.po_id}-${pager.page}-${idx}`} className="transition-colors hover:bg-surface-secondary">
                <td className="py-1.5 pe-3 font-mono text-accent-600">
                  <Link href={`/admin/purchase-orders?tab=orders&po=${row.po_id}`} className="hover:underline">
                    {row.po_number}
                  </Link>
                </td>
                <td data-label={t('products.view.suppliers.date')} className="whitespace-nowrap py-1.5 pe-3 text-foreground-secondary">{f.date(row.order_date)}</td>
                <td data-label={t('products.view.suppliers.supplier')} className="py-1.5 pe-3 text-foreground">{row.supplier_name}</td>
                <td data-label="SKU" className="py-1.5 pe-3 text-foreground-muted">
                  {row.sku ? (
                    <span className="inline-flex items-center gap-1 font-mono text-xs text-foreground">
                      {row.sku}
                      <CopySku sku={row.sku} />
                    </span>
                  ) : row.sub_variant_name ? (
                    <span>
                      {row.variant_name ? `${row.variant_name} — ` : ''}
                      {row.sub_variant_name}
                    </span>
                  ) : (
                    row.variant_name || '—'
                  )}
                </td>
                <td data-label={t('products.view.suppliers.qty')} className="py-1.5 pe-3 text-end text-foreground">{row.quantity}</td>
                <td data-label={t('products.view.suppliers.unitCost')} className="py-1.5 pe-3 text-end text-foreground">{m.money(Number(row.unit_cost))}</td>
                <td data-label={t('products.view.suppliers.total')} className="py-1.5 text-end text-foreground">{row.line_total_incl_gst != null ? m.money(Number(row.line_total_incl_gst)) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager control={pager} noun={t('products.view.suppliers.noun')} className="mt-2 border-t border-border-default" />
    </div>
  )
}

export function SupplierDetailsCard({ productId }: { productId: string }) {
  const t = useTranslations('admin.commerce')
  const { data, loading, loaded, load } = useSupplierDetails(productId)
  const made = data?.made ?? []
  // Nothing bought beside what the store makes: no hint to add a supplier either.
  const allMade = made.some((m: any) => m.level === 'product') || (made.length > 0 && !data?.primarySupplier && !data?.suppliers?.length)
  return (
    <CollapsibleCard title={t('products.view.suppliers.title')} onOpen={load}>
      {loading && <LoadingLines lines={4} />}
      {!loading && data && (
        <div className="space-y-4">
          {made.length > 0 && <MadeByUs made={made} />}
          {!allMade && <div>
            <Heading>{t('products.view.suppliers.primary')}</Heading>
            <PrimarySupplier s={data.primarySupplier} />
          </div>}
          {!allMade && <div>
            <Heading>{t('products.view.suppliers.byPrice')}</Heading>
            {data.suppliers?.length > 0 ? (
              <div className="space-y-4">
                {groupByLeaf(data.suppliers, t).map(([leafKey, g]) => (
                  <LeafSuppliers
                    key={leafKey}
                    label={g.label}
                    rows={g.rows}
                    best={(data.bestByLeaf || {})[leafKey]}
                    lowest={data.lowestHistByLeaf?.[leafKey]}
                    last={data.lastPurchaseByLeaf?.[leafKey]}
                  />
                ))}
              </div>
            ) : (
              <Note>{t('products.view.suppliers.none')}</Note>
            )}
          </div>}
          <div>
            <Heading
              action={
                <Link href="/admin/purchase-orders?tab=orders" className="text-xs text-accent-600 hover:underline">
                  {t('products.view.suppliers.viewAllPos')}
                </Link>
              }
            >
              {t('products.view.suppliers.history')}
            </Heading>
            <PurchaseHistory rows={data.purchaseHistory || []} />
          </div>
        </div>
      )}
      {!loading && loaded && !data && <p className="text-xs text-foreground-muted">{t('products.view.suppliers.loadFailed')}</p>}
    </CollapsibleCard>
  )
}
