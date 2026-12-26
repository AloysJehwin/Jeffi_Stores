import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import ShelvingOverviewSkeleton from './ShelvingOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('shelving.title')} description={t('shelving.description')}>
      <LoadingTabs tabs={[t('shelving.tabs.overview'), t('shelving.tabs.locations')]} period />
      <div className="space-y-3">
        <ShelvingOverviewSkeleton />
      </div>
    </PageLoading>
  )
}
