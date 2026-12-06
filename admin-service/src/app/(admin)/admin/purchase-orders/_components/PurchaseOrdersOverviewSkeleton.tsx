import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingSection } from '@/components/admin/kit/skeleton'

/** The Purchase Orders overview body while its data loads. */
export default function PurchaseOrdersOverviewSkeleton() {
  const t = useTranslations('admin.commerce')
  return (
    <>
      <LoadingKpis
        labels={[
          t('purchaseOrders.overview.kpi.raised'),
          t('purchaseOrders.overview.kpi.goodsReceived'),
          t('purchaseOrders.overview.kpi.avgValue'),
          t('purchaseOrders.overview.kpi.openPos'),
          t('purchaseOrders.overview.kpi.overdue'),
          t('purchaseOrders.overview.kpi.partial'),
          t('purchaseOrders.overview.kpi.onTime'),
          t('purchaseOrders.overview.kpi.payables'),
        ]}
      />
      <LoadingSection title={t('purchaseOrders.overview.needsAttention')} lines={3} />
      <LoadingChart title={t('purchaseOrders.overview.raisedVsReceived')} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <LoadingSection title={t('purchaseOrders.overview.openByStatus')} lines={4} />
        <LoadingSection title={t('purchaseOrders.overview.topBySpend')} lines={4} />
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <LoadingSection title={t('purchaseOrders.overview.overdueTitle')} lines={4} />
        <LoadingSection title={t('purchaseOrders.overview.partialTitle')} lines={4} />
      </div>
      <LoadingSection title={t('purchaseOrders.overview.reorderTitle')} lines={4} />
    </>
  )
}
