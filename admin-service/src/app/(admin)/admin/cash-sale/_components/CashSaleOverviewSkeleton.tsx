import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingSection, LoadingTable } from '@/components/admin/kit/skeleton'

/** The Cash Sales overview body while its data loads; abroad (`india` false) without the GST tile. */
export default function CashSaleOverviewSkeleton({ india = true }: { india?: boolean }) {
  const t = useTranslations('admin.commerce')
  const numeric = [t('cashSale.overview.units'), t('cashSale.overview.bills'), t('cashSale.overview.sales')]
  return (
    <>
      <LoadingKpis labels={[t('cashSale.overview.salesToday'), t('cashSale.overview.salesInPeriod'), t('cashSale.overview.bills'), t('cashSale.overview.averageBill'), t('cashSale.overview.perTradingDay'), t('cashSale.overview.unitsSold'), ...(india ? [t('cashSale.overview.gstCollected')] : []), t('cashSale.overview.cancelled')]} />
      <div className="grid grid-cols-1 gap-5 max-md:gap-4 lg:grid-cols-2">
        <LoadingSection title={t('cashSale.overview.needsAttention')} lines={3} />
        <LoadingSection title={t('cashSale.overview.byPaymentMode')} lines={3} />
      </div>
      <LoadingChart title={t('cashSale.overview.salesOverTime')} />
      <div className="grid grid-cols-1 gap-5 max-md:gap-4 lg:grid-cols-2">
        <LoadingChart title={india ? t('cashSale.overview.byHour') : t('cashSale.overview.abroad.byHour')} height="h-32" />
        <LoadingSection title={t('cashSale.overview.topItems')}>
          <LoadingTable bare rows={5} columns={[t('cashSale.overview.item'), ...numeric]} numeric={numeric} />
        </LoadingSection>
      </div>
    </>
  )
}
