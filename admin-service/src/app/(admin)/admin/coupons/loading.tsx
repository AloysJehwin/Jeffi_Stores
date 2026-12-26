import { useTranslations } from 'next-intl'
import { LoadingTabs, LoadingToolbar, PageLoading } from '@/components/admin/kit/skeleton'
import CouponsOverviewLoading from './_components/CouponsOverviewLoading'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('coupons.title')} description={t('coupons.description')} actions={1}>
      <LoadingTabs tabs={[t('shared.overviewTabs.overview'), t('coupons.title'), t('coupons.page.drafts')]} period />
      <div className="space-y-4">
        <LoadingToolbar filters={1} />
        <CouponsOverviewLoading />
      </div>
    </PageLoading>
  )
}
