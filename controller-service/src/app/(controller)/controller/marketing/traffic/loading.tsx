import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import { ECOM_TRAFFIC_TABS } from '@controller/lib/marketing/ecom-traffic/types'
import TrafficTabLoading from './_components/TrafficLoading'

export default function Loading() {
  const t = useTranslations('controller.marketing')
  return (
    <PageLoading title={t('traffic.title')} description={t('traffic.description')}>
      {/* i18n-keys: controller.marketing.traffic.tabs.* */}
      <LoadingTabs tabs={ECOM_TRAFFIC_TABS.map(id => t(`traffic.tabs.${id}`))} active={0} period />
      <TrafficTabLoading tab="overview" />
    </PageLoading>
  )
}
