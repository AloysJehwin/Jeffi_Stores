import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import DelhiveryOverviewSkeleton from './_components/DelhiveryOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('delhivery.tabs.pickups')} description={t('delhivery.description')} back={t('delhivery.ordersBack')}>
      <div className="space-y-5 max-md:space-y-4">
        <LoadingTabs tabs={[t('delhivery.tabs.overview'), 'Delhivery']} period />
        <div className="space-y-4">
          <DelhiveryOverviewSkeleton />
        </div>
      </div>
    </PageLoading>
  )
}
