import { useTranslations } from 'next-intl'
import { LoadingTabs, LoadingToolbar, PageLoading } from '@/components/admin/kit/skeleton'
import QuotationsOverviewSkeleton from './_components/QuotationsOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('quotations.noun')} description={t('quotations.page.description')}>
      <LoadingTabs tabs={[t('quotations.tabs.overview'), t('quotations.noun'), t('quotations.tabs.drafts')]} period />
      <LoadingToolbar filters={2} />
      <QuotationsOverviewSkeleton />
    </PageLoading>
  )
}
