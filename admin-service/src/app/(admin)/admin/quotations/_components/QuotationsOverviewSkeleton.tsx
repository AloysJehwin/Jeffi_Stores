import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingSection, LoadingTable } from '@/components/admin/kit/skeleton'

/** The Quotations overview body while its data loads. */
export default function QuotationsOverviewSkeleton() {
  const t = useTranslations('admin.commerce')
  const customerCols = [t('quotations.overview.cols.quotes'), t('quotations.overview.cols.quoted'), t('quotations.overview.kpi.accepted'), t('quotations.overview.cols.acceptedValue'), t('quotations.overview.kpi.conversion')]
  return (
    <>
      <LoadingKpis labels={[t('quotations.overview.kpi.sent'), t('quotations.overview.kpi.quotedValue'), t('quotations.overview.kpi.accepted'), t('quotations.overview.kpi.conversion'), t('quotations.overview.kpi.won'), t('quotations.overview.kpi.timeToAccept'), t('quotations.overview.kpi.openPipeline'), t('quotations.overview.kpi.expiringWeek'), t('quotations.overview.kpi.averageQuote'), t('quotations.overview.kpi.lapsed')]} />
      <div className="grid grid-cols-1 gap-5 max-md:gap-4 lg:grid-cols-2">
        <LoadingSection title={t('quotations.overview.needsAttention')} lines={3} />
        <LoadingSection title={t('quotations.overview.expiringSoon')}>
          <LoadingTable bare rows={4} columns={[t('quotations.overview.cols.quote'), t('quotations.cols.customer'), t('quotations.overview.cols.left'), t('quotations.overview.cols.value')]} numeric={[t('quotations.overview.cols.left'), t('quotations.overview.cols.value')]} />
        </LoadingSection>
      </div>
      <LoadingChart title={t('quotations.overview.overTime')} />
      <LoadingSection title={t('quotations.overview.topCustomers')}>
        <LoadingTable bare rows={5} columns={[t('quotations.cols.customer'), ...customerCols]} numeric={customerCols} />
      </LoadingSection>
    </>
  )
}
