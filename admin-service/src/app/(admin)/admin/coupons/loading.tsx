import { useTranslations } from 'next-intl'
import { LoadingToolbar, PageLoading } from '@/components/admin/kit/skeleton'
import { LoadingPeriodBar, LoadingTabBar } from '../products/_components/loading-parts'
import CouponsOverviewLoading from './_components/CouponsOverviewLoading'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('coupons.title')} description={t('coupons.description')}>
      <LoadingTabBar tabs={[t('shared.overviewTabs.overview'), t('coupons.title'), t('coupons.page.drafts')]} actions={1} />
      <div className="space-y-4">
        <LoadingPeriodBar />
        <LoadingToolbar filters={1} />
        <CouponsOverviewLoading />
      </div>
    </PageLoading>
  )
}
