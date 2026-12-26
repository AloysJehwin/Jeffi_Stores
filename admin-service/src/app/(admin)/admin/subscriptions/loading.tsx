import { useTranslations } from 'next-intl'
import { LoadingTabs, LoadingToolbar, PageLoading } from '@/components/admin/kit/skeleton'
import SubscriptionsOverviewSkeleton from './_components/SubscriptionsOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('subscriptions.title')} description={t('subscriptions.description')}>
      <LoadingTabs tabs={[t('subscriptions.tabs.overview'), t('subscriptions.tabs.list')]} period />
      <LoadingToolbar filters={2} />
      <SubscriptionsOverviewSkeleton />
    </PageLoading>
  )
}
