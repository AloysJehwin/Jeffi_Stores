import { useTranslations } from 'next-intl'
import { LoadingTabs, LoadingToolbar, PageLoading } from '@/components/admin/kit/skeleton'
import ReviewsOverviewSkeleton from './_components/ReviewsOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('reviews.title')} description={t('reviews.description')}>
      <LoadingTabs tabs={[t('reviews.tabs.overview'), t('reviews.tabs.list')]} period />
      <div className="space-y-4">
        <LoadingToolbar filters={2} />
        <ReviewsOverviewSkeleton />
      </div>
    </PageLoading>
  )
}
