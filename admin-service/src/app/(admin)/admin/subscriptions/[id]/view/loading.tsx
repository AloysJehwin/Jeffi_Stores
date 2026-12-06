import { useTranslations } from 'next-intl'
import { LoadingFacts, LoadingSection, LoadingSplit, LoadingTable, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  const amount = t('subscriptions.cols.amount')
  const facts = [
    t('subscriptions.cols.plan'),
    t('subscriptions.cols.perCycle'),
    t('subscriptions.detail.shippingPerCycle'),
    t('subscriptions.detail.type'),
    t('subscriptions.detail.cyclesPaid'),
    t('subscriptions.detail.commitment'),
    t('subscriptions.detail.currentPeriod'),
    t('subscriptions.detail.accessUntil'),
    t('subscriptions.detail.collectedBy'),
    t('subscriptions.detail.razorpayId'),
    t('subscriptions.detail.consent'),
    t('subscriptions.detail.started'),
  ]
  return (
    <PageLoading back={t('subscriptions.title')} actions={2}>
      <LoadingSplit
        main={
          <>
            <LoadingSection title={t('subscriptions.detail.details')}>
              <LoadingFacts labels={facts} />
            </LoadingSection>
            <LoadingSection title={t('subscriptions.detail.cycles')}>
              <LoadingTable bare rows={4} columns={[t('subscriptions.cols.cycle'), t('subscriptions.cols.charged'), amount, t('subscriptions.cols.payment'), t('subscriptions.cols.order')]} numeric={[amount]} />
            </LoadingSection>
          </>
        }
        aside={
          <>
            <LoadingSection title={t('subscriptions.cols.customer')} lines={3} />
            <LoadingSection title={t('subscriptions.detail.deliveryAddress')} lines={2} />
            <LoadingSection title={t('subscriptions.detail.recentChanges')} lines={3} />
          </>
        }
      />
    </PageLoading>
  )
}
