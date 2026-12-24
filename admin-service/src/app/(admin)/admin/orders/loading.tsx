import { getTranslations } from 'next-intl/server'
import { LoadingTabs, LoadingToolbar, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import OrdersOverviewSkeleton from './_components/OrdersOverviewSkeleton'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'

export default async function Loading() {
  const t = await getTranslations('admin.commerce')
  const india = (await getStoreRegion().catch(() => INDIA_REGION)).isIndia
  return (
    <PageLoading title={t('orders.page.title')} description={t('orders.page.description')}>
      <LoadingTabs tabs={[t('orders.tabs.overview'), t('orders.tabs.all')]} />
      <Sk className="h-control w-full max-w-2xl rounded-lg" />
      <LoadingToolbar filters={2} />
      <OrdersOverviewSkeleton india={india} />
    </PageLoading>
  )
}
