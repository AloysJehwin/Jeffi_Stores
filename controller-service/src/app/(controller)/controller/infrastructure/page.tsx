import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { ServerCog } from 'lucide-react'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { Kpi, TabLinks } from '@/components/admin/kit/core'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { infrastructurePageActor } from '@controller/lib/infrastructure/access'
import {
  capacityView,
  cloudViews,
  getCluster,
  groupStores,
  loadInfraConfig,
  loadProvisioningQueue,
  loadAzureMtd,
  loadStorePlacements,
  loadSummary,
} from '@controller/lib/infrastructure/load'
import CloudsPanel from '@controller/components/controller/infrastructure/CloudsPanel'
import NodesPanel from '@controller/components/controller/infrastructure/NodesPanel'
import StoresPanel from '@controller/components/controller/infrastructure/StoresPanel'
import ProvisioningPanel from '@controller/components/controller/infrastructure/ProvisioningPanel'
import CapacityPanel from '@controller/components/controller/infrastructure/CapacityPanel'
import { PageIcon } from '@/components/admin/kit/page-icon'

export const dynamic = 'force-dynamic'

// i18n-keys: controller.console.infrastructure.tabs.*
const INFRA_TABS = [
  { id: 'clouds', href: '/infrastructure' },
  { id: 'nodes', href: '/infrastructure?tab=nodes' },
  { id: 'stores', href: '/infrastructure?tab=stores' },
  { id: 'provisioning', href: '/infrastructure?tab=provisioning' },
  { id: 'capacity', href: '/infrastructure?tab=capacity' },
] as const
type Tab = (typeof INFRA_TABS)[number]['id']
const isTab = (t: string | undefined): t is Tab => INFRA_TABS.some(x => x.id === t)

export default async function InfrastructurePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  if (!(await infrastructurePageActor())) redirect('/')
  const t = await getTranslations('controller.console')

  const { tab: raw } = await searchParams
  const tab: Tab = isTab(raw) ? raw : 'clouds'
  const [cluster, queue] = await Promise.all([getCluster(), loadProvisioningQueue()])
  const summary = await loadSummary(queue)
  const nodesReady = cluster.connected ? `${cluster.nodes.filter(n => n.ready).length}/${cluster.nodes.length}` : '—'

  // Jeffi Stores is placed in the configured Azure region (it has no tenant_infra row).
  const placements = async () => {
    const cfg = await loadInfraConfig()
    return { cfg, stores: await loadStorePlacements(cluster, undefined, cfg.accounts.azure?.region) }
  }
  let body: React.ReactNode
  if (tab === 'clouds') {
    const [{ cfg, stores }, azureMtd] = await Promise.all([placements(), loadAzureMtd()])
    body = <CloudsPanel clouds={cloudViews(cfg, stores, cluster, azureMtd)} />
  } else if (tab === 'nodes') body = <NodesPanel cluster={cluster} flagship={summary.flagship} />
  else if (tab === 'stores') body = <StoresPanel groups={groupStores((await placements()).stores, cluster)} connected={cluster.connected} />
  else if (tab === 'provisioning') body = <ProvisioningPanel jobs={queue} flagship={summary.flagship} />
  else {
    const { cfg, stores } = await placements()
    body = <CapacityPanel capacity={capacityView(cfg, cluster, stores)} connected={cluster.connected} />
  }

  return (
    <PageBody>
      <PageHeader title={t('nav.infrastructure')} description={t('infrastructure.description')} media={<PageIcon><ServerCog className="h-5 w-5" /></PageIcon>} />
      <WidgetArea area="console.infrastructure.kpis">
        <Kpi key="cluster" label={t('infrastructure.kpi.cluster')} value={cluster.connected ? cluster.name : t('infrastructure.kpi.notConnected')} sub={cluster.connected ? cluster.version ?? undefined : t('infrastructure.kpi.usageUnknown')} href="/infrastructure?tab=nodes" />
        <Kpi key="nodes_ready" label={t('infrastructure.kpi.nodesReady')} value={nodesReady} href="/infrastructure?tab=nodes" />
        <Kpi key="stores_with_infra" label={t('infrastructure.kpi.storesWithInfra')} value={String(summary.stores)} href="/infrastructure?tab=stores" />
        <Kpi key="builds_in_progress" label={t('infrastructure.kpi.buildsInProgress')} value={String(summary.queue.live)} sub={summary.queue.stuck ? t('infrastructure.kpi.stuck', { count: summary.queue.stuck }) : undefined} href="/infrastructure?tab=provisioning" />
        <Kpi key="failed_builds" label={t('infrastructure.kpi.failedBuilds')} value={String(summary.queue.failed)} href="/infrastructure?tab=provisioning" />
      </WidgetArea>
      <TabLinks tabs={INFRA_TABS.map(x => ({ ...x, label: t(`infrastructure.tabs.${x.id}`) }))} value={tab} replace />
      {body}
    </PageBody>
  )
}
