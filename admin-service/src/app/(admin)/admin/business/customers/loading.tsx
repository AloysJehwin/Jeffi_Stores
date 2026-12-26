import { useTranslations } from 'next-intl'
import { LoadingTabs, LoadingToolbar, PageLoading } from '@/components/admin/kit/skeleton'
import B2bCustomersOverviewSkeleton from './_components/B2bCustomersOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.customers')
  return (
    <PageLoading title={t('business.customers.title')} description={t('business.customers.description')}>
      <LoadingTabs tabs={[t('business.overviewTab'), t('business.customers.allAccounts')]} period />
      <LoadingToolbar filters={2} />
      <B2bCustomersOverviewSkeleton />
    </PageLoading>
  )
}
