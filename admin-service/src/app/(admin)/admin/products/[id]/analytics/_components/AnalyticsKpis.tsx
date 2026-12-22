import { useTranslations } from 'next-intl'
import { Kpi, numStr } from '@/components/admin/kit'
import { rupees, type AnalyticsData } from './analytics'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

export function AnalyticsKpis({ totals }: { totals: AnalyticsData['totals'] }) {
  const t = useTranslations('admin.commerce')
  const sold = { count: totals.quantitySold, shown: numStr(totals.quantitySold) }
  return (
    <WidgetArea area="products.detail.analytics.kpis">
      <Kpi label={t('products.analytics.views')} value={numStr(totals.views)} sub={t('products.analytics.unique', { count: numStr(totals.uniqueViewers) })} />
      <Kpi label={t('products.analytics.cartAdds')} value={numStr(totals.cartAdds)} sub={totals.activeCarts > 0 ? t('products.analytics.activeNow', { count: totals.activeCarts }) : undefined} />
      <Kpi label={t('products.analytics.orders')} value={numStr(totals.orders)} sub={t('products.analytics.unitsSold', sold)} />
      <Kpi label={t('products.analytics.revenue')} value={rupees(totals.revenue)} sub={t('products.analytics.perView', { amount: totals.revenuePerView })} />
      <Kpi label={t('products.analytics.conversion')} value={`${totals.conversionRate}%`} sub={t('products.analytics.cartToOrder', { rate: totals.cartConversionRate })} highlight={totals.conversionRate >= 5} />
    </WidgetArea>
  )
}
