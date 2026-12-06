import { useTranslations } from 'next-intl'
import { PageLoading, LoadingTabs } from '@/components/admin/kit/skeleton'
import { TRAFFIC_TABS } from '@/lib/traffic/types'
import TrafficTabLoading, { PeriodBarLoading } from './_components/TrafficLoading'

export default function Loading() {
  const t = useTranslations('admin.marketing')
  return (
    <PageLoading title={t('traffic.title')} description={t('traffic.description')}>
      <LoadingTabs tabs={TRAFFIC_TABS.map(id => t(`traffic.tabs.${id}`))} active={0} />
      <PeriodBarLoading />
      <TrafficTabLoading tab="overview" />
    </PageLoading>
  )
}
