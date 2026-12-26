import { useTranslations } from 'next-intl'
import { LoadingTabs, LoadingToolbar, PageLoading } from '@/components/admin/kit/skeleton'
import InventoryOverviewSkeleton from './_components/InventoryOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('inventory.title')} description={t('inventory.description')}>
      <LoadingTabs tabs={[t('inventory.tabs.overview'), t('inventory.tabs.ledger'), t('inventory.tabs.valuation')]} period />
      <LoadingToolbar filters={2} />
      <InventoryOverviewSkeleton />
    </PageLoading>
  )
}
