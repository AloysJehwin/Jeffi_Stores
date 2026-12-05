import { useTranslations } from 'next-intl'
import { ServerCog } from 'lucide-react'
import { PageIcon } from '@/components/admin/kit/page-icon'
import { LoadingCards, LoadingKpis, LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <PageLoading title={t('nav.infrastructure')} description={t('infrastructure.description')} media={<PageIcon><ServerCog className="h-5 w-5" /></PageIcon>}>
      <LoadingKpis labels={[t('infrastructure.kpi.cluster'), t('infrastructure.kpi.nodesReady'), t('infrastructure.kpi.storesWithInfra'), t('infrastructure.kpi.buildsInProgress'), t('infrastructure.kpi.failedBuilds')]} />
      <LoadingTabs tabs={[t('infrastructure.tabs.clouds'), t('infrastructure.tabs.nodes'), t('infrastructure.tabs.stores'), t('infrastructure.tabs.provisioning'), t('infrastructure.tabs.capacity')]} active={0} />
      <LoadingCards count={2} cols={2} height="h-64" />
    </PageLoading>
  )
}
