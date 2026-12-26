import { useTranslations } from 'next-intl'
import { LoadingTabs, LoadingToolbar, PageLoading } from '@/components/admin/kit/skeleton'
import SuppliersOverviewSkeleton from './_components/SuppliersOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('suppliers.page.title')} description={t('suppliers.page.description')}>
      <LoadingTabs tabs={[t('suppliers.tabs.overview'), t('suppliers.tabs.suppliers'), t('suppliers.tabs.drafts')]} period />
      <LoadingToolbar filters={2} />
      <SuppliersOverviewSkeleton />
    </PageLoading>
  )
}
