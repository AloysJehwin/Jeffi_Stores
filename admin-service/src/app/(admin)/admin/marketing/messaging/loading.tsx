import { useTranslations } from 'next-intl'
import { PageLoading, Sk } from '@/components/admin/kit/skeleton'
import { LoadingTabBar } from '../../products/_components/loading-parts'
import { MessagingOverviewTabLoading } from './_components/MessagingLoading'

export default function Loading() {
  const t = useTranslations('admin.marketing')
  return (
    // The description names only the channels Site Controls leaves on.
    <PageLoading title={t('messaging.title')} description={<Sk className="mt-1 h-3.5 w-72" />}>
      <LoadingTabBar tabs={[t('messaging.tabs.overview'), t('messaging.tabs.messages'), t('messaging.tabs.drafts')]} actions={1} />
      <MessagingOverviewTabLoading />
    </PageLoading>
  )
}
