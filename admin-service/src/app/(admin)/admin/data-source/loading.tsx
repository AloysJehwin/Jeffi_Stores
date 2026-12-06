import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import DataSourceOverviewSkeleton from './_components/DataSourceOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.core')
  return (
    <PageLoading title={t('dataSource.title')} description={t('dataSource.description')}>
      <div className="space-y-4">
        <LoadingTabs tabs={[t('dataSource.tabs.overview'), t('dataSource.tabs.import'), t('dataSource.tabs.sheet'), t('dataSource.tabs.history')]} />
        <DataSourceOverviewSkeleton />
      </div>
    </PageLoading>
  )
}
