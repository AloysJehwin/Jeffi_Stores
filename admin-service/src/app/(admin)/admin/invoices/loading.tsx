import { useTranslations } from 'next-intl'
import { LoadingTabs, LoadingToolbar, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import InvoicesOverviewSkeleton from './_components/InvoicesOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('invoices.noun')} description={t('invoices.page.description')}>
      <LoadingTabs tabs={[t('invoices.tabs.overview'), t('invoices.noun'), t('invoices.tabs.drafts')]} />
      <Sk className="h-control w-full max-w-2xl rounded-lg" />
      <LoadingToolbar filters={2} />
      <InvoicesOverviewSkeleton />
    </PageLoading>
  )
}
