import { ServerCog } from 'lucide-react'
import { PageIcon } from '@/components/admin/kit/page-icon'
import { LoadingCards, LoadingKpis, LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  return (
    <PageLoading title="Clouds & nodes" description="Clouds, the cluster’s nodes, which store runs where, provisioning and headroom." media={<PageIcon><ServerCog className="h-5 w-5" /></PageIcon>}>
      <LoadingKpis labels={['Cluster', 'Nodes ready', 'Stores with infrastructure', 'Builds in progress', 'Failed builds']} />
      <LoadingTabs tabs={['Clouds', 'Clusters & nodes', 'Stores', 'Provisioning', 'Capacity']} active={0} />
      <LoadingCards count={2} cols={2} height="h-64" />
    </PageLoading>
  )
}
