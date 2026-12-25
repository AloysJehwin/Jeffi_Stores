import { useTranslations } from 'next-intl'
import { LoadingTabs, LoadingToolbar, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import ReturnsOverviewSkeleton from './_components/ReturnsOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('returns.title')} description={t('returns.description')}>
      <div className="space-y-5 max-md:space-y-4">
        <LoadingTabs tabs={[t('returns.tabs.overview'), t('returns.tabs.list')]} />
        <div className="space-y-4">
          <Sk className="h-control w-full max-w-2xl rounded-lg" />
          <LoadingToolbar filters={3} />
          <ReturnsOverviewSkeleton />
        </div>
      </div>
    </PageLoading>
  )
}
