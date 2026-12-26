import { useTranslations } from 'next-intl'
import { LoadingTabs, LoadingToolbar, PageLoading } from '@/components/admin/kit/skeleton'
import ReviewFormsOverviewLoading from './_components/ReviewFormsOverviewLoading'

export default function Loading() {
  const t = useTranslations('admin.customers')
  return (
    <PageLoading title={t('reviewForms.title')} description={t('reviewForms.description')} actions={1}>
      <LoadingTabs tabs={[t('reviewForms.tabs.overview'), t('reviewForms.forms'), t('reviewForms.tabs.drafts')]} period />
      <div className="space-y-4">
        <LoadingToolbar filters={1} />
        <ReviewFormsOverviewLoading />
      </div>
    </PageLoading>
  )
}
