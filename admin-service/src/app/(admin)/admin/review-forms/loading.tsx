import { useTranslations } from 'next-intl'
import { LoadingToolbar, PageLoading } from '@/components/admin/kit/skeleton'
import { LoadingPeriodBar, LoadingTabBar } from '../products/_components/loading-parts'
import ReviewFormsOverviewLoading from './_components/ReviewFormsOverviewLoading'

export default function Loading() {
  const t = useTranslations('admin.customers')
  return (
    <PageLoading title={t('reviewForms.title')} description={t('reviewForms.description')}>
      <LoadingTabBar tabs={[t('reviewForms.tabs.overview'), t('reviewForms.forms'), t('reviewForms.tabs.drafts')]} actions={1} />
      <div className="space-y-4">
        <LoadingPeriodBar />
        <LoadingToolbar filters={1} />
        <ReviewFormsOverviewLoading />
      </div>
    </PageLoading>
  )
}
