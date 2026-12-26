import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingSection, LoadingTable } from '@/components/admin/kit/skeleton'

/** The Orders overview body while its data loads; abroad (`india` false) without the cash-on-delivery parts, and by
 *  town (`byTown`) where the country's addresses name no state. */
export default function OrdersOverviewSkeleton({ india = true, byTown = false }: { india?: boolean; byTown?: boolean }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('admin.customers')
  const orders = t('orders.page.title')
  const value = t('orders.overview.value')
  const share = t('orders.overview.share')
  const kpis = [
    t('orders.overview.kpi.ordersPlaced'),
    t('orders.overview.kpi.orderValue'),
    t('orders.overview.kpi.averageOrder'),
    t('orders.overview.kpi.paidRevenue'),
    t('orders.overview.kpi.cancelRate'),
    ...(india ? [t('orders.overview.kpi.codShare')] : []),
    t('orders.overview.kpi.shipped'),
    t('orders.overview.kpi.timeToDispatch'),
    t('orders.overview.kpi.delivered'),
    t('orders.overview.kpi.timeInTransit'),
    t('orders.overview.kpi.onTime'),
    ...(india ? [t('orders.overview.kpi.rtoRate')] : []),
  ]
  return (
    <>
      <LoadingKpis labels={kpis} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <LoadingSection title={t('orders.overview.needsAttention')} lines={3} />
        <LoadingSection title={t('orders.overview.openOrdersNow')} lines={4} />
      </div>
      <LoadingChart title={t('orders.overview.ordersOverTime')} />
      <div className={india ? 'grid grid-cols-1 gap-4 lg:grid-cols-3' : 'grid grid-cols-1 gap-4 lg:grid-cols-2'}>
        {india && <LoadingSection title={t('orders.overview.paymentMix')} lines={3} />}
        <LoadingSection title={t('orders.overview.byChannel')} lines={3} />
        <LoadingSection title={t('orders.overview.cancellationsByReason')} lines={3} />
      </div>
      <LoadingSection title={byTown ? tc('crm.geography.topCities') : t('orders.overview.topStates')}>
        <LoadingTable bare rows={5} columns={[byTown ? t('quotations.cols.city') : t('orders.overview.state'), orders, value, share]} numeric={[orders, value, share]} />
      </LoadingSection>
    </>
  )
}
