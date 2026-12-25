import { useTranslations } from 'next-intl'
import { LoadingTabs, LoadingToolbar, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import ReplacementsOverviewSkeleton from './_components/ReplacementsOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('replacements.title')} description={t('replacements.description')}>
      <div className="space-y-5 max-md:space-y-4">
        <LoadingTabs tabs={[t('replacements.tabs.overview'), t('replacements.tabs.list')]} />
        <div className="space-y-4">
          <Sk className="h-control w-full max-w-2xl rounded-lg" />
          <LoadingToolbar filters={3} />
          <ReplacementsOverviewSkeleton />
        </div>
      </div>
    </PageLoading>
  )
}
