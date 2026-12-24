import { getTranslations } from 'next-intl/server'
import { LoadingTabs, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { OverviewTabSkeleton } from './_components/FinanceSkeletons'

const TABS = ['overview', 'receivables', 'payables', 'transactions', 'bank', 'pl', 'cashflow', 'codRemittance', 'marketplaces', 'disputes', 'messaging', 'aiCosts']
// FinancialClient hides these outside India.
const INDIA_ONLY = ['bank', 'codRemittance', 'marketplaces', 'disputes']

export default async function Loading() {
  const t = await getTranslations('admin.commerce')
  const india = (await getStoreRegion().catch(() => INDIA_REGION)).isIndia
  return (
    <PageLoading title={t('financial.title')} description={t('financial.description')}>
      {/* i18n-keys: admin.commerce.financial.tabs.* */}
      <LoadingTabs tabs={TABS.filter(k => india || !INDIA_ONLY.includes(k)).map(k => t(`financial.tabs.${k}`))} />
      <Sk className="h-control w-full max-w-2xl rounded-lg" />
      <OverviewTabSkeleton />
    </PageLoading>
  )
}
