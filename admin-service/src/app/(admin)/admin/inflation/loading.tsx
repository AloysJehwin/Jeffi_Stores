import { useTranslations } from 'next-intl'
import { PageLoading } from '@/components/admin/kit/skeleton'
import { LoadingPeriodBar, LoadingTabBar } from '../products/_components/loading-parts'
import InflationOverviewSkeleton from './_components/InflationOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading
      title={t('inflation.title')}
      description={t('inflation.description')}
    >
      <LoadingTabBar tabs={[t('inflation.tabs.overview'), t('inflation.tabs.history')]} />
      <div className="space-y-4">
        <LoadingPeriodBar />
        <InflationOverviewSkeleton />
      </div>
    </PageLoading>
  )
}
