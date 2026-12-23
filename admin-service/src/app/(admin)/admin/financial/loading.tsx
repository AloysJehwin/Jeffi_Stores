import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import { OverviewTabSkeleton } from './_components/FinanceSkeletons'

const TABS = ['overview', 'receivables', 'payables', 'transactions', 'bank', 'pl', 'cashflow', 'codRemittance', 'marketplaces', 'disputes', 'messaging', 'aiCosts']

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('financial.title')} description={t('financial.description')}>
      {/* i18n-keys: admin.commerce.financial.tabs.* */}
      <LoadingTabs tabs={TABS.map(k => t(`financial.tabs.${k}`))} />
      <Sk className="h-control w-full max-w-2xl rounded-lg" />
      <OverviewTabSkeleton />
    </PageLoading>
  )
}
