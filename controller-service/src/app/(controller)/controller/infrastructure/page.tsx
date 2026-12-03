import { redirect } from 'next/navigation'
import { ServerCog } from 'lucide-react'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { Kpi, KpiGrid, TabLinks } from '@/components/admin/kit/core'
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

const INFRA_TABS = [
  { id: 'clouds', label: 'Clouds', href: '/infrastructure' },
  { id: 'nodes', label: 'Clusters & nodes', href: '/infrastructure?tab=nodes' },
  { id: 'stores', label: 'Stores', href: '/infrastructure?tab=stores' },
  { id: 'provisioning', label: 'Provisioning', href: '/infrastructure?tab=provisioning' },
  { id: 'capacity', label: 'Capacity', href: '/infrastructure?tab=capacity' },
] as const
type Tab = (typeof INFRA_TABS)[number]['id']
const isTab = (t: string | undefined): t is Tab => INFRA_TABS.some(x => x.id === t)

const INFRA_DESCRIPTION = 'Clouds, the cluster’s nodes, which store runs where, provisioning and headroom.'

export default async function InfrastructurePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  if (!(await infrastructurePageActor())) redirect('/')

  const { tab: raw } = await searchParams
  const tab: Tab = isTab(raw) ? raw : 'clouds'
  const [cluster, queue] = await Promise.all([getCluster(), loadProvisioningQueue()])
  const summary = await loadSummary(queue)
  const nodesReady = cluster.connected ? `${cluster.nodes.filter(n => n.ready).length}/${cluster.nodes.length}` : '—'

  let body: React.ReactNode
  if (tab === 'clouds') {
    const [cfg, stores, azureMtd] = await Promise.all([loadInfraConfig(), loadStorePlacements(cluster), loadAzureMtd()])
    body = <CloudsPanel clouds={cloudViews(cfg, stores, cluster, azureMtd)} />
  } else if (tab === 'nodes') body = <NodesPanel cluster={cluster} />
  else if (tab === 'stores') body = <StoresPanel groups={groupStores(await loadStorePlacements(cluster), cluster)} connected={cluster.connected} />
  else if (tab === 'provisioning') body = <ProvisioningPanel jobs={queue} />
  else body = <CapacityPanel capacity={capacityView(await loadInfraConfig(), cluster)} connected={cluster.connected} />

  return (
    <PageBody>
      <PageHeader title="Clouds & nodes" description={INFRA_DESCRIPTION} media={<PageIcon><ServerCog className="h-5 w-5" /></PageIcon>} />
      <KpiGrid>
        <Kpi label="Cluster" value={cluster.connected ? cluster.name : 'Not connected'} sub={cluster.connected ? cluster.version ?? undefined : 'Nodes and usage unknown'} href="/infrastructure?tab=nodes" />
        <Kpi label="Nodes ready" value={nodesReady} href="/infrastructure?tab=nodes" />
        <Kpi label="Stores with infrastructure" value={String(summary.stores)} href="/infrastructure?tab=stores" />
        <Kpi label="Builds in progress" value={String(summary.queue.live)} sub={summary.queue.stuck ? `${summary.queue.stuck} stuck` : undefined} href="/infrastructure?tab=provisioning" />
        <Kpi label="Failed builds" value={String(summary.queue.failed)} href="/infrastructure?tab=provisioning" />
      </KpiGrid>
      <TabLinks tabs={INFRA_TABS} value={tab} replace />
      {body}
    </PageBody>
  )
}
