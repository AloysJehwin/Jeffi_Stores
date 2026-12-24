import { getTranslations } from 'next-intl/server'
import { LoadingTabs, LoadingToolbar, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import InvoicesOverviewSkeleton from './_components/InvoicesOverviewSkeleton'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'

export default async function Loading() {
  const t = await getTranslations('admin.commerce')
  const india = (await getStoreRegion().catch(() => INDIA_REGION)).isIndia
  return (
    <PageLoading title={t('invoices.noun')} description={t('invoices.page.description')}>
      <LoadingTabs tabs={[t('invoices.tabs.overview'), t('invoices.noun'), t('invoices.tabs.drafts')]} />
      <Sk className="h-control w-full max-w-2xl rounded-lg" />
      <LoadingToolbar filters={2} />
      <InvoicesOverviewSkeleton india={india} />
    </PageLoading>
  )
}
