import { useTranslations } from 'next-intl'
import { LoadingCards, LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import { teamTabs } from '../team-text'

export default function Loading() {
  const t = useTranslations('controller.console')
  const tabs = teamTabs(t)
  return (
    <PageLoading title={t('devCredentials.title')} description={t('devCredentials.description')}>
      <LoadingTabs tabs={tabs.map(x => x.label)} active={Math.max(0, tabs.findIndex(x => x.id === 'dev-credentials'))} />
      <LoadingCards count={2} cols={2} />
    </PageLoading>
  )
}
