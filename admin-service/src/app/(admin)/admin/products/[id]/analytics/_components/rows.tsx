import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { ap } from '@/lib/shared/admin-path'
import { DataTable, numStr, pct, type DataCol } from '@/components/admin/kit'
import type { VariantRow } from '@/lib/catalog/product-insights-shared'
import { price, wholeMoney, type Buyer, type Referrer } from './analytics'

export function ReferrerRow({ r }: { r: Referrer }) {
  const f = useStoreFormatters()
  return (
    <div className="flex items-center justify-between gap-2 text-sm">
      <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground" title={r.referrer}>{r.referrer}</span>
      <span className="shrink-0 text-xs tabular-nums text-foreground-secondary">{f.number(r.sessions)}</span>
    </div>
  )
}

/** What each option brought; on phones a card per option. */
export function VariantTable({ rows, money }: { rows: VariantRow[]; money: boolean }) {
  const cur = useStoreConfig().region?.currency
  const t = useTranslations('admin.commerce')
  const cols: DataCol<VariantRow>[] = [
    { key: 'name', label: t('products.view.variants.variant'), wrap: true, sort: v => v.variantName ?? '', render: v => v.variantName || <span className="italic text-foreground-muted">{t('products.analytics.noVariant')}</span> },
    { key: 'orders', label: t('products.analytics.orders'), num: true, hideBelow: 'xl', sort: v => v.orders, render: v => numStr(v.orders, cur) },
    { key: 'units', label: t('products.analytics.units'), num: true, sort: v => v.quantity, render: v => numStr(v.quantity, cur) },
    { key: 'revenue', label: t('products.analytics.revenue'), num: true, sort: v => v.revenue, render: v => <span className="font-semibold">{wholeMoney(v.revenue, cur)}</span> },
    { key: 'share', label: t('products.analytics.share'), num: true, sort: v => v.share ?? 0, render: v => pct(v.share) },
    ...(money ? [{ key: 'profit', label: t('products.analytics.profit'), num: true, sort: (v: VariantRow) => v.profit ?? 0, render: (v: VariantRow) => (v.profit == null ? '-' : wholeMoney(v.profit, cur)) }] : []),
    { key: 'price', label: t('products.analytics.priceNow'), num: true, sort: v => v.priceNow ?? 0, render: v => price(v.priceNow, cur) },
  ]
  return <DataTable bare paged autoCards sortNs="variants" rows={rows} cols={cols} rowKey={v => v.key} empty={t('products.analytics.noPaidOrders')} />
}

export function BuyerRow({ b, large }: { b: Buyer; large?: boolean }) {
  const f = useStoreFormatters()
  const cur = useStoreConfig().region?.currency
  return (
    <Link
      href={ap(`/admin/orders?search=${b.orderNumber}`)}
      className={`flex items-center justify-between text-sm ${large ? 'py-2.5 max-md:min-h-control' : 'py-1.5 max-md:min-h-control'} -mx-2 rounded px-2 transition-colors hover:bg-surface-secondary/50`}
    >
      <div className="min-w-0 flex-1">
        <p className="truncate text-foreground" title={b.customerName}>{b.customerName}</p>
        <p className="text-xs text-foreground-muted">
          {f.date(b.createdAt)} · {b.quantity}× #{b.orderNumber}
        </p>
      </div>
      <span className="ms-3 whitespace-nowrap font-semibold tabular-nums text-foreground">{wholeMoney(b.total, cur)}</span>
    </Link>
  )
}
