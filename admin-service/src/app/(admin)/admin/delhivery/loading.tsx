import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import DelhiveryOverviewSkeleton from './_components/DelhiveryOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('delhivery.tabs.pickups')} description={t('delhivery.description')} back={t('delhivery.ordersBack')}>
      <div className="space-y-5 max-md:space-y-4">
        <LoadingTabs tabs={[t('delhivery.tabs.overview'), 'Delhivery']} />
        <div className="space-y-4">
          <Sk className="h-control w-full max-w-2xl rounded-lg" />
          <DelhiveryOverviewSkeleton />
        </div>
      </div>
    </PageLoading>
  )
}
