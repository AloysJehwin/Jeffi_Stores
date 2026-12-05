import { useTranslations } from 'next-intl'
import { LoadingTabs, LoadingToolbar, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import B2bCustomersOverviewSkeleton from './_components/B2bCustomersOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.customers')
  return (
    <PageLoading title={t('business.customers.title')} description={t('business.customers.description')}>
      <LoadingTabs tabs={[t('business.overviewTab'), t('business.customers.allAccounts')]} />
      <Sk className="h-control w-full max-w-2xl rounded-lg" />
      <LoadingToolbar filters={2} />
      <B2bCustomersOverviewSkeleton />
    </PageLoading>
  )
}
