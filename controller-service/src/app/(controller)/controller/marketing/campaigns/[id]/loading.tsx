import { useTranslations } from 'next-intl'
import { LoadingCards, LoadingLines, LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'

// The campaign's name shimmers; its actions stand top right with its status below them.
export default function Loading() {
  const t = useTranslations('controller.marketing')
  return (
    <PageLoading back={t('campaigns.title')} actions={3} states={1}>
      <LoadingLines lines={1} />
      <LoadingTabs tabs={[t('campaigns.view.tabs.insights'), t('campaigns.view.tabs.recipients'), t('campaigns.view.tabs.test')]} />
      <LoadingCards count={4} cols={4} height="h-24" />
    </PageLoading>
  )
}
