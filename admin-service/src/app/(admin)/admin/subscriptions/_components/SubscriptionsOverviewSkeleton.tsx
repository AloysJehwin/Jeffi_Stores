import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingSection, LoadingTable } from '@/components/admin/kit/skeleton'

/** The Subscriptions overview body (below the period and filter bars) while its data loads. */
export default function SubscriptionsOverviewSkeleton() {
  const t = useTranslations('admin.commerce')
  const perCycle = t('subscriptions.cols.perCycle')
  const amount = t('subscriptions.cols.amount')
  return (
    <>
      <LoadingKpis labels={[t('subscriptions.status.active'), 'MRR', t('subscriptions.overview.new'), t('subscriptions.status.cancelled'), t('subscriptions.overview.churn'), t('subscriptions.overview.netNew'), t('subscriptions.overview.billed'), t('subscriptions.overview.renewalsDue'), t('subscriptions.overview.failedRenewals'), t('subscriptions.overview.ending')]} />
      <div className="grid grid-cols-1 gap-5 max-md:gap-4 lg:grid-cols-2">
        <LoadingSection title={t('subscriptions.overview.needsAttention')} lines={3} />
        <LoadingSection title={t('subscriptions.overview.failedRenewals')}>
          <LoadingTable bare rows={4} columns={[t('subscriptions.cols.customer'), t('subscriptions.cols.product'), t('subscriptions.cols.status'), perCycle]} numeric={[perCycle]} />
        </LoadingSection>
      </div>
      <LoadingChart title={t('subscriptions.overview.overTime')} />
      <div className="grid grid-cols-1 gap-5 max-md:gap-4 lg:grid-cols-3">
        <LoadingSection title={t('subscriptions.overview.dueSoon')}>
          <LoadingTable bare rows={4} columns={[t('subscriptions.cols.customer'), t('subscriptions.cols.due'), amount]} numeric={[amount]} />
        </LoadingSection>
        <LoadingSection title={t('subscriptions.overview.mrrByProduct')} lines={5} />
        <LoadingSection title={t('subscriptions.overview.byPlan')} lines={4} />
      </div>
    </>
  )
}
