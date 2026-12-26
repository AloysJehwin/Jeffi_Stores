import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import { MessagingOverviewTabLoading } from './_components/MessagingLoading'

export default function Loading() {
  const t = useTranslations('admin.marketing')
  return (
    // The description names only the channels Site Controls leaves on.
    <PageLoading title={t('messaging.title')} description={<Sk className="mt-1 h-3.5 w-72" />} actions={1}>
      <LoadingTabs tabs={[t('messaging.tabs.overview'), t('messaging.tabs.messages'), t('messaging.tabs.drafts')]} period />
      <MessagingOverviewTabLoading />
    </PageLoading>
  )
}
