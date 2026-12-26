import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { ap } from '@/lib/shared/admin-path'
import { wholeMoney, type Buyer, type Referrer, type VariantSales } from './analytics'

export function ReferrerRow({ r }: { r: Referrer }) {
  const f = useStoreFormatters()
  return (
    <div className="flex items-center justify-between gap-2 text-sm">
      <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground" title={r.referrer}>{r.referrer}</span>
      <span className="shrink-0 text-xs tabular-nums text-foreground-secondary">{f.number(r.sessions)}</span>
    </div>
  )
}

export function VariantTable({ rows }: { rows: VariantSales[] }) {
  const cur = useStoreConfig().region?.currency
  const t = useTranslations('admin.commerce')
  return (
    <table className="min-w-full text-sm">
      <thead>
        <tr className="border-b border-border-default text-xs uppercase tracking-wide text-foreground-muted">
          <th className="py-2 text-start font-semibold">{t('products.view.variants.variant')}</th>
          <th className="py-2 ps-3 text-end font-semibold">{t('products.analytics.orders')}</th>
          <th className="py-2 ps-3 text-end font-semibold">{t('products.view.suppliers.qty')}</th>
          <th className="py-2 ps-3 text-end font-semibold">{t('products.analytics.revenue')}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border-default">
        {rows.map((v, i) => (
          <tr key={i}>
            <td className="py-2 text-foreground">{v.variantName || <span className="italic text-foreground-muted">{t('products.analytics.noVariant')}</span>}</td>
            <td className="py-2 ps-3 text-end tabular-nums">{v.orders}</td>
            <td className="py-2 ps-3 text-end tabular-nums">{v.quantity}</td>
            <td className="py-2 ps-3 text-end font-semibold tabular-nums">{wholeMoney(v.revenue, cur)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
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
