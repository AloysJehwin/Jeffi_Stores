import { LoadingTable, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  return (
    <PageLoading title="Workflows" description="Workflows of nodes and agents, run by executions on lists and inputs.">
      <LoadingTable columns={['Workflow', 'Trigger', 'Status', 'Open', 'Done', 'Failed']} title="Workflows" />
    </PageLoading>
  )
}
