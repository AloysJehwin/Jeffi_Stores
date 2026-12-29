import { useTranslations } from 'next-intl'
import { LoadingTable, LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import { HOME_TABS } from './_components/tabs'

// i18n-keys: controller.marketing.campaigns.tabs.*
export default function Loading() {
  const t = useTranslations('controller.marketing')
  const col = (k: string) => t(`campaigns.list.${k}`)
  return (
    <PageLoading title={t('campaigns.title')} description={t('campaigns.description')}>
      <LoadingTabs tabs={HOME_TABS.map(id => t(`campaigns.tabs.${id}`))} />
      <LoadingTable
        toolbar={1}
        columns={['name', 'kind', 'status', 'segment', 'sent', 'openRate', 'clickRate', 'start'].map(col)}
        numeric={['sent', 'openRate', 'clickRate'].map(col)}
      />
    </PageLoading>
  )
}
