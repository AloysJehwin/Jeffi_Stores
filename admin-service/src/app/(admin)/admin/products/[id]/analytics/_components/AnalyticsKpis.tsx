import { useTranslations } from 'next-intl'
import { Kpi, numStr } from '@/components/admin/kit'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { wholeMoney, type AnalyticsData } from './analytics'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import type { Period } from '@/lib/overview/period'

export function AnalyticsKpis({ totals, period }: { totals: AnalyticsData['totals']; period?: Period | null }) {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  const f = useStoreFormatters()
  const cur = useStoreConfig().region?.currency
  const sold = { count: totals.quantitySold, shown: numStr(totals.quantitySold, cur) }
  return (
    <WidgetArea area="products.detail.analytics.kpis" period={period}>
      <Kpi label={t('products.analytics.views')} value={numStr(totals.views, cur)} sub={t('products.analytics.unique', { count: numStr(totals.uniqueViewers, cur) })} />
      <Kpi label={t('products.analytics.cartAdds')} value={numStr(totals.cartAdds, cur)} sub={totals.activeCarts > 0 ? t('products.analytics.activeNow', { count: totals.activeCarts }) : undefined} />
      <Kpi label={t('products.analytics.orders')} value={numStr(totals.orders, cur)} sub={t('products.analytics.unitsSold', sold)} />
      <Kpi label={t('products.analytics.revenue')} value={wholeMoney(totals.revenue, cur)} sub={india ? t('products.analytics.perView', { amount: totals.revenuePerView }) : t('products.abroad.perView', { amount: f.money(Number(totals.revenuePerView)) })} />
      <Kpi label={t('products.analytics.conversion')} value={`${totals.conversionRate}%`} sub={t('products.analytics.cartToOrder', { rate: totals.cartConversionRate })} highlight={totals.conversionRate >= 5} />
    </WidgetArea>
  )
}
