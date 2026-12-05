import { useTranslations } from 'next-intl'
import { LoadingTabs, LoadingToolbar, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import RfqsOverviewSkeleton from './_components/RfqsOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.customers')
  return (
    <PageLoading title={t('business.rfqs.title')} description={t('business.rfqs.description')}>
      <LoadingTabs tabs={[t('business.overviewTab'), t('business.rfqs.allRfqs'), t('business.rfqs.draftReplies')]} />
      <Sk className="h-control w-full max-w-2xl rounded-lg" />
      <LoadingToolbar filters={2} />
      <RfqsOverviewSkeleton />
    </PageLoading>
  )
}
