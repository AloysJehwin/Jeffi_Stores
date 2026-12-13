import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import { PackingSplitSkeleton } from './PackingOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.packing')
  return (
    <PageLoading title={t('title')} description={t('description')} actions={2}>
      <LoadingTabs tabs={[t('tabs.overview'), t('tabs.bench'), t('tabs.dispatch'), t('tabs.hold'), t('tabs.settings')]} active={1} />
      <PackingSplitSkeleton />
    </PageLoading>
  )
}
