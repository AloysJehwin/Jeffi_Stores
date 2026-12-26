import { getTranslations } from 'next-intl/server'
import { LoadingTabs, LoadingToolbar, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import CustomersOverviewSkeleton from './_components/CustomersOverviewSkeleton'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { addressHasRegion } from '@/lib/shared/address-formats'

export default async function Loading() {
  const t = await getTranslations('admin.customers')
  const region = await getStoreRegion().catch(() => INDIA_REGION)
  return (
    <PageLoading title={t('customers.title')} description={t('customers.description')}>
      <LoadingTabs tabs={[t('customers.overview.tab'), t('customers.title')]} />
      <Sk className="h-control w-full max-w-2xl rounded-lg" />
      <LoadingToolbar filters={2} />
      <CustomersOverviewSkeleton byTown={!addressHasRegion(region.country)} />
    </PageLoading>
  )
}
