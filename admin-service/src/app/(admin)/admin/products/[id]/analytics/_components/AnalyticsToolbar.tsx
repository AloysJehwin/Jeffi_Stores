import { useTranslations } from 'next-intl'
import CopySku from '@/components/ui/CopySku'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { numStr } from '@/components/admin/kit/format'
import { DaysBar } from '@/components/admin/kit/period'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useIsMobile } from '@/hooks/useIsMobile'
import { PHONE_RANGES, RANGES, type AnalyticsData } from './analytics'

const stockTone = (stock: number) =>
  stock === 0 ? 'text-red-600 dark:text-red-400' : stock < 10 ? 'text-orange-600 dark:text-orange-400' : 'text-green-600 dark:text-green-400'

/** The day range and Export at the end of the tab line; SKU, brand and stock under it. */
export function AnalyticsToolbar({ product, days, loading, onRange }: { product: AnalyticsData['product']; days: number; loading: boolean; onRange: (d: number) => void }) {
  const t = useTranslations('admin.commerce')
  const phone = useIsMobile()
  const currency = useStoreConfig().region?.currency
  return (
    <>
      <DaysBar value={days} onChange={onRange} days={phone ? PHONE_RANGES : RANGES} busy={loading} actions={<ExportButton exportKey="products.analytics" query={`product=${product.id}&days=${days}`} />} />
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-foreground-muted">
        <span className="inline-flex min-w-0 items-center font-mono [overflow-wrap:anywhere]">
          SKU: {product.sku}
          {product.sku && <CopySku sku={product.sku} className="ms-1" />}
        </span>
        {product.brandName && <span>{t('products.analytics.brand', { name: product.brandName })}</span>}
        <span>
          {t.rich('products.analytics.stock', {
            stock: numStr(product.stock, currency),
            v: chunks => <span className={`font-semibold tabular-nums ${stockTone(product.stock)}`}>{chunks}</span>,
          })}
        </span>
      </div>
    </>
  )
}
