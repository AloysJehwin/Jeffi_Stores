import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import WarehousesOverviewSkeleton from './WarehousesOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.warehouses')
  return (
    <PageLoading title={t('title')} description={t('description')}>
      <LoadingTabs tabs={[t('tabs.overview'), t('tabs.warehouses'), t('tabs.products'), t('tabs.routing')]} period />
      <div className="space-y-3">
        <WarehousesOverviewSkeleton />
      </div>
    </PageLoading>
  )
}
