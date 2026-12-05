import { useTranslations } from 'next-intl'
import { LoadingTabs, LoadingToolbar, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import CustomersOverviewSkeleton from './_components/CustomersOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.customers')
  return (
    <PageLoading title={t('customers.title')} description={t('customers.description')}>
      <LoadingTabs tabs={[t('customers.overview.tab'), t('customers.title')]} />
      <Sk className="h-control w-full max-w-2xl rounded-lg" />
      <LoadingToolbar filters={2} />
      <CustomersOverviewSkeleton />
    </PageLoading>
  )
}
