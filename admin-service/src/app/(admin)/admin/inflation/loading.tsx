import { getTranslations } from 'next-intl/server'
import { PageLoading } from '@/components/admin/kit/skeleton'
import { LoadingTabBar } from '../products/_components/loading-parts'
import InflationOverviewSkeleton from './_components/InflationOverviewSkeleton'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'

export default async function Loading() {
  const t = await getTranslations('admin.commerce')
  const india = (await getStoreRegion().catch(() => INDIA_REGION)).isIndia
  return (
    <PageLoading
      title={t('inflation.title')}
      description={india ? t('inflation.description') : t('inflation.abroad.description')}
    >
      <LoadingTabBar tabs={[t('inflation.tabs.overview'), t('inflation.tabs.history')]} />
      <div className="space-y-4">
        <InflationOverviewSkeleton />
      </div>
    </PageLoading>
  )
}
