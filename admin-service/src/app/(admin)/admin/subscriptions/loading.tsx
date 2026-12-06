import { useTranslations } from 'next-intl'
import { LoadingTabs, LoadingToolbar, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import SubscriptionsOverviewSkeleton from './_components/SubscriptionsOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('subscriptions.title')} description={t('subscriptions.description')}>
      <LoadingTabs tabs={[t('subscriptions.tabs.overview'), t('subscriptions.tabs.list')]} />
      <Sk className="h-control w-full max-w-2xl rounded-lg" />
      <LoadingToolbar filters={2} />
      <SubscriptionsOverviewSkeleton />
    </PageLoading>
  )
}
