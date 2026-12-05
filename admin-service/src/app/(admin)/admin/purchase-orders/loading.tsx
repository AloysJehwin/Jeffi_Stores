import { useTranslations } from 'next-intl'
import { LoadingTabs, LoadingToolbar, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import PurchaseOrdersOverviewSkeleton from './_components/PurchaseOrdersOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('purchaseOrders.page.title')} description={t('purchaseOrders.page.description')}>
      <LoadingTabs tabs={[t('purchaseOrders.tabs.overview'), t('purchaseOrders.tabs.orders'), t('purchaseOrders.tabs.drafts')]} />
      <Sk className="h-control w-full max-w-2xl rounded-lg" />
      <LoadingToolbar filters={2} />
      <PurchaseOrdersOverviewSkeleton />
    </PageLoading>
  )
}
