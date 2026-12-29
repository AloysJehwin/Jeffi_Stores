import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingSection, PageLoading } from '@/components/admin/kit/skeleton'

// The dataset's name shimmers.
export default function Loading() {
  const t = useTranslations('controller.marketing')
  return (
    <PageLoading back={t('campaigns.tabs.data')}>
      <LoadingKpis labels={[t('campaigns.data.rows'), t('campaigns.data.source'), t('campaigns.data.lastSynced')]} />
      <LoadingSection title={t('campaigns.data.settings')} lines={3} />
      <LoadingSection title={t('campaigns.dataNew.mapping')} lines={3} />
      <LoadingSection title={t('campaigns.rows.title')} lines={6} />
    </PageLoading>
  )
}
