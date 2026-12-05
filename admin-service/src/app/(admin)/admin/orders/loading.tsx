import { useTranslations } from 'next-intl'
import { LoadingTabs, LoadingToolbar, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import OrdersOverviewSkeleton from './_components/OrdersOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('orders.page.title')} description={t('orders.page.description')}>
      <LoadingTabs tabs={[t('orders.tabs.overview'), t('orders.tabs.all')]} />
      <Sk className="h-control w-full max-w-2xl rounded-lg" />
      <LoadingToolbar filters={2} />
      <OrdersOverviewSkeleton />
    </PageLoading>
  )
}
